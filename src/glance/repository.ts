import { fromRow, type Row } from "../adapters/d1-store";
import type { MessageRecord } from "../domain/types";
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
  force: boolean;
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
  markRunning(input: MarkRunningInput): Promise<number>;
  saveReady(input: SaveReadyInput): Promise<{ applied: boolean }>;
  saveError(input: { generation: number; error: string; updatedAt: string }): Promise<void>;
  listTodos(): Promise<GlanceTodoRecord[]>;
  mergeTodos(todos: readonly GlanceTodoDraft[], now: Date): Promise<void>;
  patchTodo(id: string, status: GlanceTodoStatus, now: Date): Promise<GlanceTodoRecord | null>;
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
           AND received_at >= ?
         ORDER BY received_at DESC, id DESC
         LIMIT ?`,
      )
      .bind(opts.now.toISOString(), opts.windowStart.toISOString(), opts.limit)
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

  async markRunning(input: MarkRunningInput): Promise<number> {
    const row = await this.db
      .prepare(
        `INSERT INTO ai_glance_state (
          id, status, window_hours, window_max_messages, window_start, window_end,
          trigger_reason, trigger_message_id, generation, updated_at
        ) VALUES (?, 'running', ?, ?, ?, ?, ?, ?, 1, ?)
        ON CONFLICT(id) DO UPDATE SET
          status = 'running',
          generation = ai_glance_state.generation + 1,
          updated_at = excluded.updated_at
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
      )
      .first<{ generation: number }>();
    return row?.generation ?? 1;
  }

  async saveReady(input: SaveReadyInput): Promise<{ applied: boolean }> {
    const reportJson = JSON.stringify(input.report);
    const guardSql = input.force
      ? "generation = ?"
      : "(generation = ? AND (latest_message_at IS NULL OR ? IS NULL OR latest_message_at <= ?))";
    const guardBinds = input.force
      ? [input.generation]
      : [input.generation, input.latestMessageAt, input.latestMessageAt];

    const res = await this.db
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
         WHERE id = ? AND ${guardSql}`,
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
        ...guardBinds,
      )
      .run();
    return { applied: (res.meta.changes ?? 0) > 0 };
  }

  async saveError(input: { generation: number; error: string; updatedAt: string }): Promise<void> {
    await this.db
      .prepare(
        `UPDATE ai_glance_state
         SET status = 'error', last_error = ?, updated_at = ?
         WHERE id = ? AND generation = ?`,
      )
      .bind(input.error.slice(0, 300), input.updatedAt, STATE_ID, input.generation)
      .run();
  }

  async listTodos(): Promise<GlanceTodoRecord[]> {
    const [openRes, historyRes] = await this.db.batch([
      this.db.prepare(
        `SELECT * FROM ai_glance_todos
         WHERE status = 'open'
         ORDER BY CASE priority WHEN 'high' THEN 0 ELSE 1 END ASC, last_seen_at DESC`,
      ),
      this.db.prepare(
        `SELECT * FROM ai_glance_todos
         WHERE status IN ('done', 'dismissed')
         ORDER BY updated_at DESC
         LIMIT 50`,
      ),
    ]);
    const open = ((openRes?.results ?? []) as TodoRow[]).map(mapTodoRow);
    const history = ((historyRes?.results ?? []) as TodoRow[]).map(mapTodoRow);
    return [...open, ...history];
  }

  async mergeTodos(todos: readonly GlanceTodoDraft[], now: Date): Promise<void> {
    if (!todos.length) return;
    const iso = now.toISOString();
    const stmts: D1PreparedStatement[] = [];
    for (const item of todos) {
      const msgJson = JSON.stringify(item.sourceMessageIds);
      const threadJson = JSON.stringify(item.sourceThreadIds);
      stmts.push(
        this.db
          .prepare(
            `INSERT INTO ai_glance_todos (
              id, fingerprint, title, detail, priority, due_at, status,
              source_message_ids_json, source_thread_ids_json,
              first_seen_at, last_seen_at, completed_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, NULL, ?)
            ON CONFLICT(fingerprint) DO UPDATE SET
              title = CASE WHEN ai_glance_todos.status = 'open' THEN excluded.title ELSE ai_glance_todos.title END,
              detail = CASE WHEN ai_glance_todos.status = 'open' THEN excluded.detail ELSE ai_glance_todos.detail END,
              priority = CASE WHEN ai_glance_todos.status = 'open' THEN excluded.priority ELSE ai_glance_todos.priority END,
              due_at = CASE WHEN ai_glance_todos.status = 'open' THEN excluded.due_at ELSE ai_glance_todos.due_at END,
              source_message_ids_json = excluded.source_message_ids_json,
              source_thread_ids_json = excluded.source_thread_ids_json,
              last_seen_at = excluded.last_seen_at,
              updated_at = excluded.updated_at`,
          )
          .bind(
            this.newId(),
            item.fingerprint,
            item.title,
            item.detail,
            item.priority,
            item.dueAt,
            msgJson,
            threadJson,
            iso,
            iso,
            iso,
          ),
      );
    }
    for (let i = 0; i < stmts.length; i += CHUNK) {
      await this.db.batch(stmts.slice(i, i + CHUNK));
    }
  }

  async patchTodo(
    id: string,
    status: GlanceTodoStatus,
    now: Date,
  ): Promise<GlanceTodoRecord | null> {
    const iso = now.toISOString();
    const completedAt = status === "done" || status === "dismissed" ? iso : null;
    const row = await this.db
      .prepare(
        `UPDATE ai_glance_todos
         SET status = ?, completed_at = ?, updated_at = ?
         WHERE id = ?
         RETURNING *`,
      )
      .bind(status, completedAt, iso, id)
      .first<TodoRow>();
    return row ? mapTodoRow(row) : null;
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
    const windowStartIso = new Date(opts.now.getTime() - opts.windowHours * 3600_000).toISOString();
    const nowIso = opts.now.toISOString();

    const [stateRow, unreadRow, todoRow] = await this.db.batch([
      this.db.prepare("SELECT * FROM ai_glance_state WHERE id = ?").bind(STATE_ID),
      this.db
        .prepare(
          `SELECT count(*) AS n FROM (
             SELECT id FROM messages
             WHERE direction = 'inbound'
               AND deleted_at IS NULL
               AND archived_at IS NULL
               AND is_read = 0
               AND action IN ('forward', 'inbox')
               AND (snoozed_until IS NULL OR snoozed_until <= ?)
               AND received_at >= ?
             ORDER BY received_at DESC, id DESC
             LIMIT ?
           )`,
        )
        .bind(nowIso, windowStartIso, opts.maxMessages),
      this.db.prepare("SELECT count(*) AS n FROM ai_glance_todos WHERE status = 'open'"),
    ]);

    const rawState = (stateRow?.results?.[0] ?? null) as StateRow | null;
    const state = rawState ? mapStateRow(rawState) : null;
    const unreadInWindow = ((unreadRow?.results?.[0] as { n: number } | undefined)?.n ?? 0) | 0;
    const openTodos = ((todoRow?.results?.[0] as { n: number } | undefined)?.n ?? 0) | 0;

    return {
      enabled: opts.enabled,
      status: state?.status ?? "idle",
      windowHours: state?.windowHours ?? opts.windowHours,
      windowMaxMessages: state?.windowMaxMessages ?? opts.maxMessages,
      unreadInWindow,
      openTodos,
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
         WHERE status IN ('done', 'dismissed') AND updated_at < ?`,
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
