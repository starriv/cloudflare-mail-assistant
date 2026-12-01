import type { PolicyKind } from "../policy/schema";
import type { PolicyMeta, PolicyStore, StoredPolicy } from "../policy/store";

interface Row {
  data: string;
  updated_by: string;
  updated_at: string;
}

export class D1PolicyStore implements PolicyStore {
  constructor(private readonly db: D1Database) {}

  async get(kind: PolicyKind): Promise<StoredPolicy | null> {
    const row = await this.db
      .prepare("SELECT data, updated_by, updated_at FROM policies WHERE kind = ?")
      .bind(kind)
      .first<Row>();
    if (!row) return null;
    let data: unknown = null;
    try {
      data = JSON.parse(row.data);
    } catch {}
    return {
      data,
      updatedBy: row.updated_by,
      updatedAt: row.updated_at,
    };
  }

  async put(
    kind: PolicyKind,
    data: unknown,
    meta: PolicyMeta,
    expectedUpdatedAt: string | null,
  ): Promise<boolean> {
    const json = JSON.stringify(data);
    const stmt =
      expectedUpdatedAt === null
        ? this.db
            .prepare(
              `INSERT INTO policies (kind, data, updated_by, updated_at)
               VALUES (?1, ?2, ?3, ?4)
               ON CONFLICT(kind) DO NOTHING`,
            )
            .bind(kind, json, meta.updatedBy, meta.updatedAt)
        : this.db
            .prepare(
              `UPDATE policies SET data = ?2, updated_by = ?3, updated_at = ?4
               WHERE kind = ?1 AND updated_at = ?5`,
            )
            .bind(kind, json, meta.updatedBy, meta.updatedAt, expectedUpdatedAt);
    const res = await stmt.run();
    return res.meta.changes > 0;
  }
}
