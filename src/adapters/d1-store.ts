import {
  ACTIONS,
  type AuthResult,
  CATEGORIES,
  type Category,
  DIRECTIONS,
  IMPORTANCE,
  type Importance,
  type KeyInfo,
  type MailAddress,
  type MessageDirection,
  type MessageRecord,
  type StoredAction,
} from "../domain/types";
import type { MessageStore, PurgeResult } from "../ports";

export interface Row {
  id: string;
  received_at: string;
  message_id: string | null;
  from_address: string;
  from_name: string | null;
  to_address: string;
  subject: string;
  category: string | null;
  importance: string | null;
  confidence: number | null;
  summary: string | null;
  key_info: string;
  action: string;
  decision_source: string;
  decision_reason: string;
  auth: string;
  classifier_trace: string | null;
  sender_rule_id: string | null;
  raw_key: string | null;
  digested_at: string | null;
  direction?: string;
  thread_id?: string;
  in_reply_to?: string | null;
  references_json?: string;
  cc?: string;
  bcc?: string;
  reply_to?: string | null;
  snippet?: string | null;
  has_attachments?: number;
  is_read?: number;
  is_starred?: number;
  archived_at?: string | null;
  snoozed_until?: string | null;
  updated_at?: string;
  deleted_at?: string | null;
  sync_seq?: number;
}

// D1 单条语句最多绑定 100 个参数
const CHUNK = 90;

/**
 * sync_seq 必须与行写入在同一个 D1 batch（事务）里分配，否则并发写入可能乱序提交，
 * 让已经推进到更大 seq 的同步客户端永久漏掉较小 seq 的行。
 * 用法：db.batch([bumpSyncSeq(db), <写入语句，sync_seq = ${SYNC_SEQ_SQL}>...])
 */
export const SYNC_SEQ_SQL = "(SELECT seq FROM sync_state WHERE k = 'messages')";

/** sync_state 中记录「已被物理删除的墓碑最大 seq」的键 */
export const PURGED_SEQ_KEY = "purged_seq";

export function bumpSyncSeq(db: D1Database): D1PreparedStatement {
  return db.prepare(
    "INSERT INTO sync_state (k, seq) VALUES ('messages', 1) ON CONFLICT(k) DO UPDATE SET seq = seq + 1",
  );
}

/** 软删除墓碑只保留 id / 时间戳 / sync_seq，清空正文、摘要、关键信息等内容列 */
export const TOMBSTONE_SET_SQL = `deleted_at = ?, updated_at = ?, raw_key = NULL, sync_seq = ${SYNC_SEQ_SQL},
  subject = '', from_address = '', from_name = NULL, to_address = '', summary = NULL, snippet = NULL,
  key_info = '{}', classifier_trace = NULL, decision_reason = '', cc = '[]', bcc = '[]', reply_to = NULL,
  message_id = NULL, in_reply_to = NULL, references_json = '[]', auth = '{}'`;

export async function currentSyncSeq(db: D1Database): Promise<number> {
  const row = await db
    .prepare("SELECT seq FROM sync_state WHERE k = 'messages'")
    .first<{ seq: number }>();
  return row?.seq ?? 0;
}

/**
 * 软删除为墓碑：同一个 batch（事务）内分配 seq 并写入全部行，返回被删行原先的 R2 raw_key。
 */
export async function softDeleteMessages(
  db: D1Database,
  ids: readonly string[],
  now: Date,
): Promise<{ affected: number; rawKeys: string[] }> {
  const unique = [...new Set(ids)];
  if (!unique.length) return { affected: 0, rawKeys: [] };
  const iso = now.toISOString();
  const stmts: D1PreparedStatement[] = [bumpSyncSeq(db)];
  for (let i = 0; i < unique.length; i += CHUNK) {
    const chunk = unique.slice(i, i + CHUNK);
    const placeholders = chunk.map(() => "?").join(",");
    stmts.push(
      db
        .prepare(
          `SELECT raw_key FROM messages WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
        )
        .bind(...chunk),
      db
        .prepare(
          `UPDATE messages SET ${TOMBSTONE_SET_SQL} WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
        )
        .bind(iso, iso, ...chunk),
    );
  }
  const results = await db.batch(stmts);
  let affected = 0;
  const rawKeys: string[] = [];
  for (let i = 1; i < results.length; i += 2) {
    for (const r of (results[i]?.results ?? []) as { raw_key: string | null }[]) {
      if (r.raw_key) rawKeys.push(r.raw_key);
    }
    affected += results[i + 1]?.meta.changes ?? 0;
  }
  return { affected, rawKeys };
}

export class D1MessageStore implements MessageStore {
  constructor(private readonly db: D1Database) {}

  async save(r: MessageRecord): Promise<void> {
    const direction = r.direction ?? "inbound";
    const updatedAt = r.updatedAt || new Date().toISOString();
    const threadId = r.threadId || r.id;

    const insert = this.db
      .prepare(
        `INSERT INTO messages (
          id, received_at, message_id, from_address, from_name, to_address, subject,
          category, importance, confidence, summary, key_info,
          action, decision_source, decision_reason, auth, classifier_trace, sender_rule_id, raw_key, digested_at,
          direction, thread_id, in_reply_to, references_json, cc, bcc, reply_to,
          snippet, has_attachments, is_read, is_starred, archived_at, snoozed_until, updated_at, deleted_at, sync_seq
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${SYNC_SEQ_SQL})`,
      )
      .bind(
        r.id,
        r.receivedAt,
        r.messageId,
        r.fromAddress,
        r.fromName,
        r.toAddress,
        r.subject,
        r.category,
        r.importance,
        r.confidence,
        r.summary,
        JSON.stringify(r.keyInfo),
        r.action,
        r.decisionSource,
        r.decisionReason,
        JSON.stringify(r.auth),
        r.classifierTrace ? JSON.stringify(r.classifierTrace) : null,
        r.senderRuleId,
        r.rawKey,
        r.digestedAt,
        direction,
        threadId,
        r.inReplyTo ?? null,
        JSON.stringify(r.references ?? []),
        JSON.stringify(r.cc ?? []),
        JSON.stringify(r.bcc ?? []),
        r.replyTo ?? null,
        r.snippet ?? null,
        r.hasAttachments ? 1 : 0,
        r.isRead ? 1 : 0,
        r.isStarred ? 1 : 0,
        r.archivedAt ?? null,
        r.snoozedUntil ?? null,
        updatedAt,
        r.deletedAt ?? null,
      );
    await this.db.batch([bumpSyncSeq(this.db), insert]);
  }

  async findThreadId(messageIds: readonly string[]): Promise<string | null> {
    const unique = [...new Set(messageIds.filter(Boolean))].slice(0, CHUNK);
    if (!unique.length) return null;
    const placeholders = unique.map(() => "?").join(",");
    const row = await this.db
      .prepare(
        `SELECT thread_id FROM messages WHERE message_id IN (${placeholders}) AND thread_id != '' ORDER BY received_at ASC LIMIT 1`,
      )
      .bind(...unique)
      .first<{ thread_id: string }>();
    return row?.thread_id ?? null;
  }

  async listUndigested(limit: number): Promise<MessageRecord[]> {
    const { results } = await this.db
      .prepare(
        "SELECT * FROM messages WHERE digested_at IS NULL AND direction = 'inbound' AND deleted_at IS NULL ORDER BY received_at ASC LIMIT ?",
      )
      .bind(limit)
      .all<Row>();
    return results.map(fromRow);
  }

  async markDigested(ids: string[], at: Date): Promise<void> {
    if (!ids.length) return;
    const stmts: D1PreparedStatement[] = [bumpSyncSeq(this.db)];
    const iso = at.toISOString();
    for (let i = 0; i < ids.length; i += CHUNK) {
      const chunk = ids.slice(i, i + CHUNK);
      stmts.push(
        this.db
          .prepare(
            `UPDATE messages SET digested_at = ?, updated_at = ?, sync_seq = ${SYNC_SEQ_SQL} WHERE id IN (${chunk.map(() => "?").join(",")})`,
          )
          .bind(iso, iso, ...chunk),
      );
    }
    await this.db.batch(stmts);
  }

  async purgeBefore(cutoff: Date): Promise<PurgeResult> {
    const iso = cutoff.toISOString();
    const nowIso = new Date().toISOString();
    // 过期的未标星已汇总收件（保留已发送 outbound 与标星邮件）
    const expiredInbound = `direction = 'inbound' AND is_starred = 0 AND deleted_at IS NULL
             AND digested_at IS NOT NULL AND received_at < ?`;
    // 超过保留期、且没有被任何草稿引用的上传附件
    const orphanUploads = `created_at < ? AND NOT EXISTS (
             SELECT 1 FROM drafts d, json_each(d.attachments_json) j
             WHERE json_extract(j.value, '$.id') = uploaded_attachments.id)`;
    const [, rawRes, inboundRes, , tombstoneRes, uploadRes] = await this.db.batch([
      bumpSyncSeq(this.db),
      this.db
        .prepare(`SELECT raw_key FROM messages WHERE ${expiredInbound} AND raw_key IS NOT NULL`)
        .bind(iso),
      // 转为墓碑而不是物理删除，让同步客户端收到 deletedIds
      this.db
        .prepare(`UPDATE messages SET ${TOMBSTONE_SET_SQL} WHERE ${expiredInbound}`)
        .bind(nowIso, nowIso, iso),
      // 记录即将被物理删除的墓碑的最大 seq：afterSeq 早于它的客户端必须全量重同步
      this.db
        .prepare(
          `INSERT INTO sync_state (k, seq)
           SELECT '${PURGED_SEQ_KEY}', COALESCE(max(sync_seq), 0) FROM messages
           WHERE deleted_at IS NOT NULL AND deleted_at < ?
           ON CONFLICT(k) DO UPDATE SET seq = max(seq, excluded.seq)`,
        )
        .bind(iso),
      // 清理超过保留期的软删除墓碑记录
      this.db
        .prepare("DELETE FROM messages WHERE deleted_at IS NOT NULL AND deleted_at < ?")
        .bind(iso),
      this.db.prepare(`SELECT r2_key FROM uploaded_attachments WHERE ${orphanUploads}`).bind(iso),
      this.db.prepare(`DELETE FROM uploaded_attachments WHERE ${orphanUploads}`).bind(iso),
    ]);
    const rawKeys = [
      ...((rawRes?.results ?? []) as { raw_key: string }[]).map((r) => r.raw_key),
      ...((uploadRes?.results ?? []) as { r2_key: string }[]).map((r) => r.r2_key),
    ];
    return {
      purged: (inboundRes?.meta.changes ?? 0) + (tombstoneRes?.meta.changes ?? 0),
      rawKeys,
    };
  }

  async purgeExpiredAux(now: Date): Promise<void> {
    const nowSec = Math.floor(now.getTime() / 1000);
    const nowIso = now.toISOString();
    await this.db.batch([
      this.db.prepare("DELETE FROM signature_nonces WHERE expires_at <= ?").bind(nowSec),
      this.db.prepare("DELETE FROM idempotency_keys WHERE expires_at <= ?").bind(nowIso),
    ]);
  }
}

const STORED_ACTIONS: readonly StoredAction[] = [...ACTIONS, "sent"];

export function fromRow(row: Row): MessageRecord {
  return {
    id: row.id,
    receivedAt: row.received_at,
    messageId: row.message_id,
    fromAddress: row.from_address,
    fromName: row.from_name,
    toAddress: row.to_address,
    subject: row.subject,
    category: oneOf(CATEGORIES, row.category) as Category | null,
    importance: oneOf(IMPORTANCE, row.importance) as Importance | null,
    confidence: row.confidence,
    summary: row.summary,
    keyInfo: parseJson<KeyInfo>(row.key_info, {}),
    action: (oneOf(STORED_ACTIONS, row.action) ?? "digest") as StoredAction,
    decisionSource: row.decision_source as MessageRecord["decisionSource"],
    decisionReason: row.decision_reason,
    auth: parseJson<AuthResult>(row.auth, {
      spf: "unknown",
      dkim: "unknown",
      dmarc: "unknown",
      authservId: null,
    }),
    classifierTrace: row.classifier_trace
      ? parseJson<MessageRecord["classifierTrace"]>(row.classifier_trace, null)
      : null,
    senderRuleId: row.sender_rule_id ?? null,
    rawKey: row.raw_key,
    digestedAt: row.digested_at,
    direction: (oneOf(DIRECTIONS, row.direction ?? null) ?? "inbound") as MessageDirection,
    threadId: row.thread_id || row.id,
    inReplyTo: row.in_reply_to ?? null,
    references: row.references_json ? parseJson<string[]>(row.references_json, []) : [],
    cc: row.cc ? parseJson<MailAddress[]>(row.cc, []) : [],
    bcc: row.bcc ? parseJson<MailAddress[]>(row.bcc, []) : [],
    replyTo: row.reply_to ?? null,
    snippet: row.snippet ?? null,
    hasAttachments: Boolean(row.has_attachments),
    isRead: Boolean(row.is_read),
    isStarred: Boolean(row.is_starred),
    archivedAt: row.archived_at ?? null,
    snoozedUntil: row.snoozed_until ?? null,
    updatedAt: row.updated_at || row.received_at,
    deletedAt: row.deleted_at ?? null,
    syncSeq: row.sync_seq ?? 0,
  };
}

function oneOf<T extends string>(values: readonly T[], v: string | null): T | null {
  return v !== null && (values as readonly string[]).includes(v) ? (v as T) : null;
}

function parseJson<T>(s: string, fallback: T): T {
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}
