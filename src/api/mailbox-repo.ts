import {
  bumpSyncSeq,
  fromRow,
  PURGED_SEQ_KEY,
  type Row,
  SYNC_SEQ_SQL,
  softDeleteMessages,
} from "../adapters/d1-store";
import { encodeCursor } from "../dashboard/query";
import type {
  Action,
  Category,
  Importance,
  MessageDirection,
  MessageRecord,
} from "../domain/types";
import {
  BATCH_OPS,
  type BatchOp,
  KEY_INFO_FIELDS,
  type KeyInfoField,
  MAILBOX_VIEWS,
  type MailboxCounts,
  type MailboxView,
} from "./contract";

export {
  BATCH_OPS,
  type BatchOp,
  KEY_INFO_FIELDS,
  type KeyInfoField,
  MAILBOX_VIEWS,
  type MailboxCounts,
  type MailboxView,
};

export interface V1MessageQuery {
  view: MailboxView;
  direction?: MessageDirection;
  category?: Category;
  importance?: Importance;
  unreadOnly?: boolean;
  hasKeyInfo?: KeyInfoField;
  threadId?: string;
  q?: string;
  cursor?: { receivedAt: string; id: string };
  limit: number;
}

export interface V1MessagePage {
  items: MessageRecord[];
  nextCursor: string | null;
}

export interface MessagePatch {
  isRead?: boolean;
  isStarred?: boolean;
  archived?: boolean;
  snoozedUntil?: string | null;
  action?: Action;
  decisionSource?: MessageRecord["decisionSource"];
  decisionReason?: string;
  senderRuleId?: string | null;
}

export interface BatchResult {
  affected: number;
  rawKeys: string[];
}

export interface SyncPage {
  updated: MessageRecord[];
  deletedIds: string[];
  nextCursor: string | null;
  latestSeq: number;
  /** afterSeq 早于已物理清理的墓碑，客户端需丢弃本地数据并从 afterSeq=0 全量同步 */
  resyncRequired: boolean;
}

export interface DigestQueue {
  items: MessageRecord[];
  pendingCount: number;
  lastDigestAt: string | null;
}

export interface MailboxRepository {
  list(query: V1MessageQuery, now: Date): Promise<V1MessagePage>;
  get(id: string): Promise<MessageRecord | null>;
  getThread(threadId: string): Promise<MessageRecord[]>;
  sync(afterSeq: number, cursor?: { seq: number; id: string }, limit?: number): Promise<SyncPage>;
  patch(id: string, patch: MessagePatch, now: Date): Promise<MessageRecord | null>;
  batch(ids: string[], op: BatchOp, now: Date): Promise<BatchResult>;
  listDigestQueue(limit: number): Promise<DigestQueue>;
  counts(now: Date): Promise<MailboxCounts>;
}

const CHUNK = 90;

export class D1MailboxRepository implements MailboxRepository {
  constructor(private readonly db: D1Database) {}

  async list(query: V1MessageQuery, now: Date): Promise<V1MessagePage> {
    const where: string[] = ["deleted_at IS NULL"];
    const binds: unknown[] = [];
    const nowIso = now.toISOString();

    switch (query.view) {
      case "focus":
        where.push(
          "direction = 'inbound'",
          "action = 'forward'",
          "archived_at IS NULL",
          "(snoozed_until IS NULL OR snoozed_until <= ?)",
        );
        binds.push(nowIso);
        break;
      case "digest":
        where.push(
          "direction = 'inbound'",
          "action = 'digest'",
          "archived_at IS NULL",
          "(snoozed_until IS NULL OR snoozed_until <= ?)",
        );
        binds.push(nowIso);
        break;
      case "quarantine":
        where.push("direction = 'inbound'", "action = 'quarantine'", "archived_at IS NULL");
        break;
      case "snoozed":
        where.push("archived_at IS NULL", "snoozed_until IS NOT NULL", "snoozed_until > ?");
        binds.push(nowIso);
        break;
      case "sent":
        where.push("direction = 'outbound'", "archived_at IS NULL");
        break;
      case "starred":
        where.push("is_starred = 1");
        break;
      case "archived":
        where.push("archived_at IS NOT NULL");
        break;
      case "all":
        break;
    }

    if (query.direction) {
      where.push("direction = ?");
      binds.push(query.direction);
    }
    if (query.category) {
      where.push("category = ?");
      binds.push(query.category);
    }
    if (query.importance) {
      where.push("importance = ?");
      binds.push(query.importance);
    }
    // 已发送邮件保存时即为已读，未读过滤对 outbound / sent 视图无意义
    if (query.unreadOnly && query.view !== "sent" && query.direction !== "outbound") {
      where.push("is_read = 0");
    }
    if (query.hasKeyInfo) {
      where.push(`json_extract(key_info, '$.${query.hasKeyInfo}') IS NOT NULL`);
    }
    if (query.threadId) {
      where.push("thread_id = ?");
      binds.push(query.threadId);
    }
    if (query.q) {
      const like = `%${query.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      where.push(
        `(subject LIKE ? ESCAPE '\\' OR from_address LIKE ? ESCAPE '\\' OR from_name LIKE ? ESCAPE '\\' OR to_address LIKE ? ESCAPE '\\' OR cc LIKE ? ESCAPE '\\' OR summary LIKE ? ESCAPE '\\' OR snippet LIKE ? ESCAPE '\\')`,
      );
      binds.push(like, like, like, like, like, like, like);
    }
    if (query.cursor) {
      where.push("(received_at < ? OR (received_at = ? AND id < ?))");
      binds.push(query.cursor.receivedAt, query.cursor.receivedAt, query.cursor.id);
    }

    const sql = `SELECT * FROM messages WHERE ${where.map((w) => `(${w})`).join(" AND ")} ORDER BY received_at DESC, id DESC LIMIT ?`;
    const { results } = await this.db
      .prepare(sql)
      .bind(...binds, query.limit + 1)
      .all<Row>();

    const items = results.slice(0, query.limit).map(fromRow);
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        results.length > query.limit && last
          ? encodeCursor({ receivedAt: last.receivedAt, id: last.id })
          : null,
    };
  }

  async get(id: string): Promise<MessageRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM messages WHERE id = ? AND deleted_at IS NULL")
      .bind(id)
      .first<Row>();
    return row ? fromRow(row) : null;
  }

  async getThread(threadId: string): Promise<MessageRecord[]> {
    const { results } = await this.db
      .prepare(
        "SELECT * FROM messages WHERE thread_id = ? AND deleted_at IS NULL ORDER BY received_at ASC, id ASC",
      )
      .bind(threadId)
      .all<Row>();
    return results.map(fromRow);
  }

  async sync(
    afterSeq: number,
    cursor?: { seq: number; id: string },
    limit = 100,
  ): Promise<SyncPage> {
    const where: string[] = ["sync_seq > ?"];
    const binds: unknown[] = [afterSeq];
    if (cursor) {
      where.push("(sync_seq > ? OR (sync_seq = ? AND id > ?))");
      binds.push(cursor.seq, cursor.seq, cursor.id);
    }

    const sql = `SELECT * FROM messages WHERE ${where.join(" AND ")} ORDER BY sync_seq ASC, id ASC LIMIT ?`;
    // 同一个 batch 内读取 seq 状态与数据行，保证两者是同一时刻的快照
    const [stateRes, rowsRes] = await this.db.batch([
      this.db.prepare(
        `SELECT
          (SELECT seq FROM sync_state WHERE k = 'messages') AS latest,
          (SELECT seq FROM sync_state WHERE k = '${PURGED_SEQ_KEY}') AS purged`,
      ),
      this.db.prepare(sql).bind(...binds, limit + 1),
    ]);
    const state = (
      (stateRes?.results ?? []) as { latest: number | null; purged: number | null }[]
    )[0];
    const latestSeq = state?.latest ?? 0;
    const purgedSeq = state?.purged ?? 0;
    const results = (rowsRes?.results ?? []) as Row[];

    // 客户端的检查点早于已物理删除的墓碑：增量同步无法再告知那些删除，必须全量重同步
    if (afterSeq > 0 && afterSeq < purgedSeq) {
      return { updated: [], deletedIds: [], nextCursor: null, latestSeq, resyncRequired: true };
    }

    const slice = results.slice(0, limit);
    const updated: MessageRecord[] = [];
    const deletedIds: string[] = [];
    for (const row of slice) {
      if (row.deleted_at) {
        deletedIds.push(row.id);
      } else {
        updated.push(fromRow(row));
      }
    }

    const last = slice.at(-1);
    const hasMore = results.length > limit && Boolean(last);
    const lastSeq = last?.sync_seq ?? afterSeq;
    return {
      updated,
      deletedIds,
      nextCursor: hasMore && last ? `${last.sync_seq ?? 0}|${last.id}` : null,
      // 还有下一页时，最后一个 seq 分组可能没取完：只报告已完整交付的 seq，
      // 客户端即使只用 afterSeq 续传也不会跳过同组剩余行
      latestSeq: hasMore ? Math.max(afterSeq, lastSeq - 1) : Math.max(latestSeq, lastSeq),
      resyncRequired: false,
    };
  }

  async patch(id: string, patch: MessagePatch, now: Date): Promise<MessageRecord | null> {
    const sets: string[] = [];
    const binds: unknown[] = [];
    const iso = now.toISOString();

    if (patch.isRead !== undefined) {
      sets.push("is_read = ?");
      binds.push(patch.isRead ? 1 : 0);
    }
    if (patch.isStarred !== undefined) {
      sets.push("is_starred = ?");
      binds.push(patch.isStarred ? 1 : 0);
    }
    if (patch.archived !== undefined) {
      sets.push("archived_at = ?");
      binds.push(patch.archived ? iso : null);
    }
    if (patch.snoozedUntil !== undefined) {
      sets.push("snoozed_until = ?");
      binds.push(patch.snoozedUntil);
    }
    if (patch.action !== undefined) {
      sets.push("action = ?");
      binds.push(patch.action);
    }
    if (patch.decisionSource !== undefined) {
      sets.push("decision_source = ?");
      binds.push(patch.decisionSource);
    }
    if (patch.decisionReason !== undefined) {
      sets.push("decision_reason = ?");
      binds.push(patch.decisionReason);
    }
    if (patch.senderRuleId !== undefined) {
      sets.push("sender_rule_id = ?");
      binds.push(patch.senderRuleId);
    }

    if (!sets.length) return this.get(id);

    sets.push("updated_at = ?", `sync_seq = ${SYNC_SEQ_SQL}`);
    binds.push(iso, id);

    const [, res] = await this.db.batch([
      bumpSyncSeq(this.db),
      this.db
        .prepare(`UPDATE messages SET ${sets.join(", ")} WHERE id = ? AND deleted_at IS NULL`)
        .bind(...binds),
    ]);
    if (!res?.meta.changes) return null;
    return this.get(id);
  }

  async batch(ids: string[], op: BatchOp, now: Date): Promise<BatchResult> {
    const unique = [...new Set(ids)];
    if (!unique.length) return { affected: 0, rawKeys: [] };
    const iso = now.toISOString();

    if (op === "delete") return softDeleteMessages(this.db, unique, now);

    let setClause: string;
    let setBinds: unknown[];
    switch (op) {
      case "mark_read":
        setClause = `is_read = 1, updated_at = ?, sync_seq = ${SYNC_SEQ_SQL}`;
        setBinds = [iso];
        break;
      case "mark_unread":
        setClause = `is_read = 0, updated_at = ?, sync_seq = ${SYNC_SEQ_SQL}`;
        setBinds = [iso];
        break;
      case "star":
        setClause = `is_starred = 1, updated_at = ?, sync_seq = ${SYNC_SEQ_SQL}`;
        setBinds = [iso];
        break;
      case "unstar":
        setClause = `is_starred = 0, updated_at = ?, sync_seq = ${SYNC_SEQ_SQL}`;
        setBinds = [iso];
        break;
      case "archive":
        setClause = `archived_at = ?, updated_at = ?, sync_seq = ${SYNC_SEQ_SQL}`;
        setBinds = [iso, iso];
        break;
      case "unarchive":
        setClause = `archived_at = NULL, updated_at = ?, sync_seq = ${SYNC_SEQ_SQL}`;
        setBinds = [iso];
        break;
    }

    const stmts: D1PreparedStatement[] = [bumpSyncSeq(this.db)];
    for (let i = 0; i < unique.length; i += CHUNK) {
      const chunk = unique.slice(i, i + CHUNK);
      const placeholders = chunk.map(() => "?").join(",");
      stmts.push(
        this.db
          .prepare(
            `UPDATE messages SET ${setClause} WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
          )
          .bind(...setBinds, ...chunk),
      );
    }
    const results = await this.db.batch(stmts);
    const affected = results.slice(1).reduce((n, r) => n + (r?.meta.changes ?? 0), 0);
    return { affected, rawKeys: [] };
  }

  async listDigestQueue(limit: number): Promise<DigestQueue> {
    const [itemsRes, metaRes] = await this.db.batch([
      this.db
        .prepare(
          `SELECT * FROM messages
           WHERE direction = 'inbound' AND deleted_at IS NULL AND action = 'digest' AND digested_at IS NULL
           ORDER BY received_at DESC LIMIT ?`,
        )
        .bind(limit),
      this.db.prepare(
        `SELECT
          (SELECT count(*) FROM messages WHERE direction = 'inbound' AND deleted_at IS NULL AND action = 'digest' AND digested_at IS NULL) AS pending,
          (SELECT max(digested_at) FROM messages WHERE direction = 'inbound' AND deleted_at IS NULL) AS last`,
      ),
    ]);

    const items = ((itemsRes?.results ?? []) as Row[]).map(fromRow);
    const meta = ((metaRes?.results ?? []) as { pending: number; last: string | null }[])[0];
    return {
      items,
      pendingCount: meta?.pending ?? 0,
      lastDigestAt: meta?.last ?? null,
    };
  }

  async counts(now: Date): Promise<MailboxCounts> {
    const nowIso = now.toISOString();
    const row = await this.db
      .prepare(
        `SELECT
          sum(CASE WHEN direction = 'inbound' AND action = 'forward' AND archived_at IS NULL AND (snoozed_until IS NULL OR snoozed_until <= ?) AND is_read = 0 THEN 1 ELSE 0 END) AS focus_unread,
          sum(CASE WHEN direction = 'inbound' AND action = 'digest' AND digested_at IS NULL AND archived_at IS NULL AND (snoozed_until IS NULL OR snoozed_until <= ?) THEN 1 ELSE 0 END) AS digest_pending,
          sum(CASE WHEN direction = 'inbound' AND action = 'quarantine' AND archived_at IS NULL AND is_read = 0 THEN 1 ELSE 0 END) AS quarantine_unread,
          sum(CASE WHEN archived_at IS NULL AND snoozed_until IS NOT NULL AND snoozed_until > ? THEN 1 ELSE 0 END) AS snoozed_count,
          sum(CASE WHEN direction = 'inbound' AND archived_at IS NULL AND (snoozed_until IS NULL OR snoozed_until <= ?) AND is_read = 0 THEN 1 ELSE 0 END) AS total_unread
        FROM messages WHERE deleted_at IS NULL`,
      )
      .bind(nowIso, nowIso, nowIso, nowIso)
      .first<{
        focus_unread: number | null;
        digest_pending: number | null;
        quarantine_unread: number | null;
        snoozed_count: number | null;
        total_unread: number | null;
      }>();

    return {
      focusUnread: row?.focus_unread ?? 0,
      digestPending: row?.digest_pending ?? 0,
      quarantineUnread: row?.quarantine_unread ?? 0,
      snoozedCount: row?.snoozed_count ?? 0,
      totalUnread: row?.total_unread ?? 0,
    };
  }
}
