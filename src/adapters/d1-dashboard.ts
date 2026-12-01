import { encodeCursor, type MessageQuery } from "../dashboard/query";
import type {
  DashboardRepository,
  DeleteMessagesResult,
  MessagePage,
  Stats,
} from "../dashboard/repository";
import { ACTIONS, type Action, type Category, type MessageRecord } from "../domain/types";
import { fromRow, type Row } from "./d1-store";

const PATH_SQL = `COALESCE(json_extract(classifier_trace, '$.resolvedBy'), decision_source)`;
const ESCALATED_SQL = `json_extract(classifier_trace, '$.escalation') IS NOT NULL`;

export class D1DashboardRepository implements DashboardRepository {
  constructor(private readonly db: D1Database) {}

  async stats(since: Date, tzOffsetMinutes: number): Promise<Stats> {
    const s = since.toISOString();
    const shift = `${tzOffsetMinutes >= 0 ? "+" : ""}${tzOffsetMinutes} minutes`;
    const [actions, categories, paths, flags, daily, queue] = await this.db.batch([
      this.db
        .prepare(
          "SELECT action, count(*) AS n FROM messages WHERE received_at >= ? GROUP BY action",
        )
        .bind(s),
      this.db
        .prepare(
          "SELECT category, count(*) AS n FROM messages WHERE received_at >= ? GROUP BY category ORDER BY n DESC",
        )
        .bind(s),
      this.db
        .prepare(
          `SELECT ${PATH_SQL} AS path, count(*) AS n FROM messages WHERE received_at >= ? GROUP BY path ORDER BY n DESC`,
        )
        .bind(s),
      this.db
        .prepare(
          `SELECT sum(CASE WHEN ${ESCALATED_SQL} THEN 1 ELSE 0 END) AS escalated, sum(CASE WHEN decision_source = 'fallback' THEN 1 ELSE 0 END) AS fallback FROM messages WHERE received_at >= ?`,
        )
        .bind(s),
      this.db
        .prepare(
          "SELECT date(received_at, ?) AS day, action, count(*) AS n FROM messages WHERE received_at >= ? GROUP BY day, action ORDER BY day",
        )
        .bind(shift, s),
      this.db.prepare(
        "SELECT (SELECT count(*) FROM messages WHERE digested_at IS NULL AND action = 'digest') AS pending, (SELECT max(digested_at) FROM messages) AS last",
      ),
    ]);

    const byAction = Object.fromEntries(ACTIONS.map((a) => [a, 0])) as Record<Action, number>;
    for (const r of rows<{ action: string; n: number }>(actions)) {
      if (r.action in byAction) byAction[r.action as Action] = r.n;
    }
    const f = rows<{ escalated: number | null; fallback: number | null }>(flags)[0];
    const q = rows<{ pending: number; last: string | null }>(queue)[0];

    return {
      total: Object.values(byAction).reduce((a, b) => a + b, 0),
      byAction,
      byCategory: rows<{ category: Category | null; n: number }>(categories).map((r) => ({
        category: r.category,
        count: r.n,
      })),
      byPath: rows<{ path: string | null; n: number }>(paths).map((r) => ({
        path: r.path ?? "unknown",
        count: r.n,
      })),
      escalated: f?.escalated ?? 0,
      fallback: f?.fallback ?? 0,
      daily: rows<{ day: string; action: Action; n: number }>(daily).map((r) => ({
        day: r.day,
        action: r.action,
        count: r.n,
      })),
      queue: { pending: q?.pending ?? 0, lastDigestAt: q?.last ?? null },
    };
  }

  async list(query: MessageQuery, since: Date): Promise<MessagePage> {
    const where: string[] = ["received_at >= ?"];
    const binds: unknown[] = [since.toISOString()];
    if (query.action) {
      where.push("action = ?");
      binds.push(query.action);
    }
    if (query.category) {
      where.push("category = ?");
      binds.push(query.category);
    }
    if (query.escalated !== undefined) {
      where.push(
        query.escalated ? ESCALATED_SQL : `json_extract(classifier_trace, '$.escalation') IS NULL`,
      );
    }
    if (query.q) {
      const like = `%${query.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      where.push(
        "(subject LIKE ? ESCAPE '\\' OR from_address LIKE ? ESCAPE '\\' OR from_name LIKE ? ESCAPE '\\')",
      );
      binds.push(like, like, like);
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

  async ruleHits(): Promise<Record<string, number>> {
    const { results } = await this.db
      .prepare(
        "SELECT sender_rule_id AS id, count(*) AS n FROM messages WHERE sender_rule_id IS NOT NULL GROUP BY sender_rule_id",
      )
      .all<{ id: string; n: number }>();
    return Object.fromEntries(results.map((r) => [r.id, r.n]));
  }

  async get(id: string): Promise<MessageRecord | null> {
    const row = await this.db.prepare("SELECT * FROM messages WHERE id = ?").bind(id).first<Row>();
    return row ? fromRow(row) : null;
  }

  async delete(ids: string[]): Promise<DeleteMessagesResult> {
    const unique = [...new Set(ids)];
    if (!unique.length) return { deleted: 0, rawKeys: [] };

    let deleted = 0;
    const rawKeys: string[] = [];
    for (let i = 0; i < unique.length; i += 90) {
      const chunk = unique.slice(i, i + 90);
      const placeholders = chunk.map(() => "?").join(",");
      const [found, res] = await this.db.batch([
        this.db
          .prepare(`SELECT raw_key FROM messages WHERE id IN (${placeholders})`)
          .bind(...chunk),
        this.db.prepare(`DELETE FROM messages WHERE id IN (${placeholders})`).bind(...chunk),
      ]);
      for (const r of rows<{ raw_key: string | null }>(found)) {
        if (r.raw_key) rawKeys.push(r.raw_key);
      }
      deleted += res?.meta.changes ?? 0;
    }
    return { deleted, rawKeys };
  }
}

function rows<T>(r: D1Result | undefined): T[] {
  return (r?.results ?? []) as T[];
}
