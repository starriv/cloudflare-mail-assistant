import { bumpSyncSeq, fromRow, type Row, SYNC_SEQ_SQL } from "../adapters/d1-store";
import type { MessageRecord } from "../domain/types";
import { projectGlance } from "./projection";
import type {
  GlanceReport,
  GlanceSourcePreview,
  GlanceStateRecord,
  GlanceStatus,
  GlanceSummary,
  GlanceTodoDraft,
  GlanceTodoRecord,
  GlanceTodoStatus,
  GlanceTriggerReason,
} from "./types";

const STATE_ID = "default";
const CHUNK = 90;

// 来自验证码、已删除或已隔离邮件的待办不能继续展示、回传给模型或被操作。
const VISIBLE_TODO = `json_array_length(source_message_ids_json) > 0 AND NOT EXISTS (
  SELECT 1 FROM json_each(source_message_ids_json) src
  LEFT JOIN messages m ON m.id = src.value
  WHERE m.id IS NULL OR m.deleted_at IS NOT NULL OR m.direction <> 'inbound'
    OR m.action NOT IN ('forward','inbox') OR m.category = 'verification'
)`;

interface TodoUpdate {
  todo: GlanceTodoRecord;
  markedReadCount: number;
}

interface StateRow {
  id: string;
  status: string;
  window_hours: number;
  window_max_messages: number;
  window_start: string;
  window_end: string;
  source_count: number;
  focus_count: number;
  normal_count: number;
  source_signature: string;
  latest_message_at: string | null;
  trigger_reason: string;
  trigger_message_id: string | null;
  report_json: string | null;
  last_error: string | null;
  generation: number;
  updated_at: string;
  last_succeeded_at: string | null;
}

interface TodoRow {
  id: string;
  fingerprint: string;
  title: string;
  detail: string;
  priority: string;
  due_at: string | null;
  status: string;
  source_message_ids_json: string;
  source_thread_ids_json: string;
  first_seen_at: string;
  last_seen_at: string;
  completed_at: string | null;
  updated_at: string;
}

export interface MarkRunningInput {
  previousGeneration: number;
  sourceSignature: string;
  windowHours: number;
  windowMaxMessages: number;
  windowStart: string;
  windowEnd: string;
  triggerReason: GlanceTriggerReason;
  triggerMessageId: string | null;
  updatedAt: string;
}

export interface SaveReadyInput {
  generation: number;
  todos?: readonly GlanceTodoDraft[];
  windowHours: number;
  windowMaxMessages: number;
  windowStart: string;
  windowEnd: string;
  sourceCount: number;
  focusCount: number;
  normalCount: number;
  sourceSignature: string;
  latestMessageAt: string | null;
  triggerReason: GlanceTriggerReason;
  triggerMessageId: string | null;
  report: GlanceReport;
  updatedAt: string;
}

export interface GlanceRepository {
  listWindowMessages(opts: {
    windowStart: Date;
    now: Date;
    limit: number;
  }): Promise<MessageRecord[]>;
  getState(): Promise<GlanceStateRecord | null>;
  current(now: Date): Promise<{ state: GlanceStateRecord | null; unread: number }>;
  markRunning(input: MarkRunningInput): Promise<number>;
  saveReady(input: SaveReadyInput): Promise<{ applied: boolean }>;
  saveError(input: { generation: number; error: string; updatedAt: string }): Promise<void>;
  listTodos(): Promise<GlanceTodoRecord[]>;
  mergeTodos(todos: readonly GlanceTodoDraft[], now: Date): Promise<void>;
  patchTodo(
    id: string,
    status: GlanceTodoStatus,
    now: Date,
    markRead?: boolean,
  ): Promise<TodoUpdate | null>;
  getSourcePreviews(ids: readonly string[]): Promise<Record<string, GlanceSourcePreview>>;
  summary(opts: {
    enabled: boolean;
    windowHours: number;
    maxMessages: number;
    now: Date;
  }): Promise<GlanceSummary>;
  purgeTodosBefore(cutoff: Date): Promise<number>;
}

export class D1GlanceRepository implements GlanceRepository {
  constructor(
    private readonly db: D1Database,
    private readonly newId: () => string = () => crypto.randomUUID(),
  ) {}

  async listWindowMessages(opts: {
    windowStart: Date;
    now: Date;
    limit: number;
  }): Promise<MessageRecord[]> {
    const { results } = await this.db
      .prepare(
        `SELECT * FROM messages
         WHERE direction = 'inbound'
           AND deleted_at IS NULL
           AND archived_at IS NULL
           AND is_read = 0
           AND action IN ('forward', 'inbox')
           AND (snoozed_until IS NULL OR snoozed_until <= ?)
           AND received_at >= ? AND received_at <= ?
         ORDER BY received_at DESC, id DESC
         LIMIT ?`,
      )
      .bind(
        opts.now.toISOString(),
        opts.windowStart.toISOString(),
        opts.now.toISOString(),
        opts.limit,
      )
      .all<Row>();
    return results.map(fromRow);
  }

  async getState(): Promise<GlanceStateRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM ai_glance_state WHERE id = ?")
      .bind(STATE_ID)
      .first<StateRow>();
    return row ? mapStateRow(row) : null;
  }

  async current(now: Date, defaults?: { windowHours: number; maxMessages: number }) {
    const state = await this.getState();
    if (!state && !defaults) return { state, unread: 0 };
    const hours = state?.windowHours ?? defaults?.windowHours ?? 24;
    const messages = await this.listWindowMessages({
      now,
      windowStart: new Date(now.getTime() - hours * 3600_000),
      limit: state?.windowMaxMessages ?? defaults?.maxMessages ?? 50,
    });
    return { state: state ? projectGlance(state, messages, now) : null, unread: messages.length };
  }

  async markRunning(input: MarkRunningInput): Promise<number> {
    const row = await this.db
      .prepare(
        `INSERT INTO ai_glance_state (
          id, status, window_hours, window_max_messages, window_start, window_end,
          trigger_reason, trigger_message_id, generation, updated_at, source_signature
        ) VALUES (?, 'running', ?, ?, ?, ?, ?, ?, 1, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          status = 'running',
          generation = ai_glance_state.generation + 1,
          source_signature = excluded.source_signature,
          last_error = NULL,
          updated_at = excluded.updated_at
        WHERE ai_glance_state.generation = ?
        RETURNING generation`,
      )
      .bind(
        STATE_ID,
        input.windowHours,
        input.windowMaxMessages,
        input.windowStart,
        input.windowEnd,
        input.triggerReason,
        input.triggerMessageId,
        input.updatedAt,
        input.sourceSignature,
        input.previousGeneration,
      )
      .first<{ generation: number }>();
    // 0 表示读取邮件期间已有另一轮刷新抢先开始，调用方需要重读邮件。
    return row?.generation ?? 0;
  }

  async saveReady(input: SaveReadyInput): Promise<{ applied: boolean }> {
    const reportJson = JSON.stringify(input.report);
    const update = this.db
      .prepare(
        `UPDATE ai_glance_state SET
          status = 'ready',
          window_hours = ?,
          window_max_messages = ?,
          window_start = ?,
          window_end = ?,
          source_count = ?,
          focus_count = ?,
          normal_count = ?,
          source_signature = ?,
          latest_message_at = ?,
          trigger_reason = ?,
          trigger_message_id = ?,
          report_json = ?,
          last_error = NULL,
          updated_at = ?,
          last_succeeded_at = ?
         WHERE id = ? AND generation = ? AND status = 'running'`,
      )
      .bind(
        input.windowHours,
        input.windowMaxMessages,
        input.windowStart,
        input.windowEnd,
        input.sourceCount,
        input.focusCount,
        input.normalCount,
        input.sourceSignature,
        input.latestMessageAt,
        input.triggerReason,
        input.triggerMessageId,
        reportJson,
        input.updatedAt,
        input.updatedAt,
        STATE_ID,
        input.generation,
      );
    // 新邮件到达或用户手动刷新后，慢请求不能写入任何待办。所有写入在一个事务中。
    const results = await this.db.batch([
      ...this.todoStatements(input.todos ?? [], input.updatedAt, input.generation),
      update,
    ]);
    return { applied: (results.at(-1)?.meta.changes ?? 0) > 0 };
  }

  async saveError(input: { generation: number; error: string; updatedAt: string }): Promise<void> {
    await this.db
      .prepare(
        `UPDATE ai_glance_state
         SET status = 'error', last_error = ?, updated_at = ?
         WHERE id = ? AND generation = ? AND status = 'running'`,
      )
      .bind(input.error.slice(0, 300), input.updatedAt, STATE_ID, input.generation)
      .run();
  }

  async listTodos(): Promise<GlanceTodoRecord[]> {
    const [openRes, historyRes] = await this.db.batch([
      this.db.prepare(
        `SELECT * FROM ai_glance_todos
         WHERE status = 'open' AND ${VISIBLE_TODO}
         ORDER BY CASE priority WHEN 'high' THEN 0 ELSE 1 END ASC, last_seen_at DESC`,
      ),
      this.db.prepare(
        `SELECT * FROM ai_glance_todos
         WHERE status IN ('done', 'dismissed') AND ${VISIBLE_TODO}
         ORDER BY updated_at DESC
         LIMIT 50`,
      ),
    ]);
    const open = ((openRes?.results ?? []) as TodoRow[]).map(mapTodoRow);
    const history = ((historyRes?.results ?? []) as TodoRow[]).map(mapTodoRow);
    return [...open, ...history];
  }

  async mergeTodos(todos: readonly GlanceTodoDraft[], now: Date): Promise<void> {
    if (todos.length) await this.db.batch(this.todoStatements(todos, now.toISOString()));
  }

  private todoStatements(todos: readonly GlanceTodoDraft[], iso: string, generation?: number) {
    return todos.map((item) => {
      const sourceIds = JSON.stringify(item.sourceMessageIds);
      return this.db
        .prepare(
          `INSERT INTO ai_glance_todos (
        id, fingerprint, title, detail, priority, due_at, status,
        source_message_ids_json, source_thread_ids_json,
        first_seen_at, last_seen_at, completed_at, updated_at
      ) SELECT ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, NULL, ?
        WHERE (? IS NULL OR EXISTS (SELECT 1 FROM ai_glance_state
          WHERE id = ? AND generation = ? AND status = 'running'))
        AND json_array_length(?) > 0
        AND NOT EXISTS (
          SELECT 1 FROM ai_glance_todos t
          WHERE t.fingerprint <> ? AND t.title = ?
            AND json_array_length(t.source_message_ids_json) = json_array_length(?)
            AND NOT EXISTS (
              SELECT value FROM json_each(?)
              EXCEPT SELECT value FROM json_each(t.source_message_ids_json)
            )
        )
        AND NOT EXISTS (
          SELECT 1 FROM json_each(?) src LEFT JOIN messages m ON m.id = src.value
          WHERE m.id IS NULL OR m.category = 'verification' OR m.deleted_at IS NOT NULL
            OR m.direction <> 'inbound' OR m.action NOT IN ('forward','inbox')
        )
      ON CONFLICT(fingerprint) DO UPDATE SET
        title = excluded.title, detail = excluded.detail, priority = excluded.priority,
        due_at = excluded.due_at, source_message_ids_json = excluded.source_message_ids_json,
        source_thread_ids_json = excluded.source_thread_ids_json,
        last_seen_at = excluded.last_seen_at, updated_at = excluded.updated_at
      WHERE ai_glance_todos.status = 'open'`,
        )
        .bind(
          this.newId(),
          item.fingerprint,
          item.title,
          item.detail,
          item.priority,
          item.dueAt,
          sourceIds,
          JSON.stringify(item.sourceThreadIds),
          iso,
          iso,
          iso,
          generation ?? null,
          STATE_ID,
          generation ?? null,
          sourceIds,
          item.fingerprint,
          item.title,
          sourceIds,
          sourceIds,
          sourceIds,
        );
    });
  }

  async patchTodo(
    id: string,
    status: GlanceTodoStatus,
    now: Date,
    markRead = false,
  ): Promise<TodoUpdate | null> {
    const iso = now.toISOString();
    const completedAt = status === "open" ? null : iso;
    const update = this.db
      .prepare(
        `UPDATE ai_glance_todos
       SET status = ?, completed_at = CASE WHEN status = ? THEN completed_at ELSE ? END, updated_at = ?
       WHERE id = ? AND ${VISIBLE_TODO} RETURNING *`,
      )
      .bind(status, status, completedAt, iso, id);
    const statements = [update];
    if (markRead) {
      statements.push(
        bumpSyncSeq(this.db),
        this.db
          .prepare(
            `UPDATE messages SET is_read = 1, updated_at = ?, sync_seq = ${SYNC_SEQ_SQL}
          WHERE is_read = 0 AND id IN (
            SELECT src.value FROM ai_glance_todos t, json_each(t.source_message_ids_json) src
            WHERE t.id = ? AND ${VISIBLE_TODO}
          )`,
          )
          .bind(iso, id),
      );
    }
    const [result, , marked] = await this.db.batch<TodoRow>(statements);
    const row = result?.results[0];
    return row ? { todo: mapTodoRow(row), markedReadCount: marked?.meta.changes ?? 0 } : null;
  }

  async getSourcePreviews(ids: readonly string[]): Promise<Record<string, GlanceSourcePreview>> {
    const unique = [...new Set(ids.filter(Boolean))];
    if (!unique.length) return {};
    const out: Record<string, GlanceSourcePreview> = {};
    for (let i = 0; i < unique.length; i += CHUNK) {
      const chunk = unique.slice(i, i + CHUNK);
      const placeholders = chunk.map(() => "?").join(",");
      const { results } = await this.db
        .prepare(
          `SELECT id, subject, from_address, from_name, received_at, is_read, action
           FROM messages
           WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
        )
        .bind(...chunk)
        .all<{
          id: string;
          subject: string;
          from_address: string;
          from_name: string | null;
          received_at: string;
          is_read: number;
          action: string;
        }>();
      for (const r of results) {
        out[r.id] = {
          id: r.id,
          subject: r.subject,
          fromAddress: r.from_address,
          fromName: r.from_name,
          receivedAt: r.received_at,
          isRead: Boolean(r.is_read),
          action: r.action as GlanceSourcePreview["action"],
        };
      }
    }
    return out;
  }

  async summary(opts: {
    enabled: boolean;
    windowHours: number;
    maxMessages: number;
    now: Date;
  }): Promise<GlanceSummary> {
    const [{ state, unread }, todos] = await Promise.all([
      this.current(opts.now, opts),
      this.db
        .prepare(
          `SELECT count(*) AS n FROM ai_glance_todos WHERE status = 'open' AND ${VISIBLE_TODO}`,
        )
        .first<{ n: number }>(),
    ]);
    return {
      enabled: opts.enabled,
      status: state?.status ?? "idle",
      windowHours: state?.windowHours ?? opts.windowHours,
      windowMaxMessages: state?.windowMaxMessages ?? opts.maxMessages,
      unreadInWindow: unread,
      openTodos: todos?.n ?? 0,
      importantCount: state?.report?.importantItems.length ?? 0,
      lastSucceededAt: state?.lastSucceededAt ?? null,
      updatedAt: state?.updatedAt ?? null,
      lastError: state?.lastError ?? null,
    };
  }

  async purgeTodosBefore(cutoff: Date): Promise<number> {
    const res = await this.db
      .prepare(
        `DELETE FROM ai_glance_todos
         WHERE updated_at < ?
           AND (
             status IN ('done', 'dismissed')
             OR NOT EXISTS (
               SELECT 1 FROM json_each(source_message_ids_json) src
               JOIN messages m ON m.id = src.value
               WHERE m.deleted_at IS NULL
                 AND m.direction = 'inbound'
                 AND m.action IN ('forward', 'inbox')
                 AND m.category <> 'verification'
             )
           )`,
      )
      .bind(cutoff.toISOString())
      .run();
    return res.meta.changes ?? 0;
  }
}

function mapStateRow(row: StateRow): GlanceStateRecord {
  let report: GlanceReport | null = null;
  if (row.report_json) {
    try {
      report = JSON.parse(row.report_json) as GlanceReport;
    } catch {
      report = null;
    }
  }
  return {
    id: row.id,
    status: (row.status as GlanceStatus) || "idle",
    windowHours: row.window_hours,
    windowMaxMessages: row.window_max_messages,
    windowStart: row.window_start,
    windowEnd: row.window_end,
    sourceCount: row.source_count,
    focusCount: row.focus_count,
    normalCount: row.normal_count,
    sourceSignature: row.source_signature,
    latestMessageAt: row.latest_message_at,
    triggerReason: row.trigger_reason === "email" ? "email" : "manual",
    triggerMessageId: row.trigger_message_id,
    report,
    lastError: row.last_error,
    generation: row.generation,
    updatedAt: row.updated_at,
    lastSucceededAt: row.last_succeeded_at,
  };
}

function mapTodoRow(row: TodoRow): GlanceTodoRecord {
  return {
    id: row.id,
    fingerprint: row.fingerprint,
    title: row.title,
    detail: row.detail,
    priority: row.priority === "high" ? "high" : "medium",
    dueAt: row.due_at,
    status: (row.status as GlanceTodoStatus) || "open",
    sourceMessageIds: parseStringArray(row.source_message_ids_json),
    sourceThreadIds: parseStringArray(row.source_thread_ids_json),
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    completedAt: row.completed_at,
    updatedAt: row.updated_at,
  };
}

function parseStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
