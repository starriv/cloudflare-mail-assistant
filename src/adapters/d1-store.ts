import {
  ACTIONS,
  type Action,
  type AuthResult,
  CATEGORIES,
  type Category,
  IMPORTANCE,
  type Importance,
  type KeyInfo,
  type MessageRecord,
} from "../domain/types";
import type { MessageStore } from "../ports";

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
  raw_key: string | null;
  digested_at: string | null;
  settings_version: number | null;
  rules_version: number | null;
  sender_rule_id: string | null;
}

// D1 单条语句最多绑定 100 个参数
const CHUNK = 90;

export class D1MessageStore implements MessageStore {
  constructor(private readonly db: D1Database) {}

  async save(r: MessageRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO messages (
          id, received_at, message_id, from_address, from_name, to_address, subject,
          category, importance, confidence, summary, key_info,
          action, decision_source, decision_reason, auth, classifier_trace, raw_key, digested_at,
          settings_version, rules_version, sender_rule_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        r.rawKey,
        r.digestedAt,
        r.settingsVersion,
        r.rulesVersion,
        r.senderRuleId,
      )
      .run();
  }

  async listUndigested(limit: number): Promise<MessageRecord[]> {
    const { results } = await this.db
      .prepare("SELECT * FROM messages WHERE digested_at IS NULL ORDER BY received_at ASC LIMIT ?")
      .bind(limit)
      .all<Row>();
    return results.map(fromRow);
  }

  async markDigested(ids: string[], at: Date): Promise<void> {
    if (!ids.length) return;
    const stmts: D1PreparedStatement[] = [];
    for (let i = 0; i < ids.length; i += CHUNK) {
      const chunk = ids.slice(i, i + CHUNK);
      stmts.push(
        this.db
          .prepare(
            `UPDATE messages SET digested_at = ? WHERE id IN (${chunk.map(() => "?").join(",")})`,
          )
          .bind(at.toISOString(), ...chunk),
      );
    }
    await this.db.batch(stmts);
  }

  async purgeBefore(cutoff: Date): Promise<number> {
    const res = await this.db
      .prepare("DELETE FROM messages WHERE received_at < ? AND digested_at IS NOT NULL")
      .bind(cutoff.toISOString())
      .run();
    return res.meta.changes ?? 0;
  }
}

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
    action: (oneOf(ACTIONS, row.action) ?? "digest") as Action,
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
    rawKey: row.raw_key,
    digestedAt: row.digested_at,
    settingsVersion: row.settings_version ?? null,
    rulesVersion: row.rules_version ?? null,
    senderRuleId: row.sender_rule_id ?? null,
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
