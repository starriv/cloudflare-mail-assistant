import type { PolicyKind } from "../policy/schema";
import type { PolicyStore, StoredVersion, VersionMeta } from "../policy/store";

interface Row {
  version: number;
  kind: string;
  data?: string;
  created_by: string;
  created_at: string;
  note: string;
}

const toMeta = (r: Row): VersionMeta => ({
  version: r.version,
  createdBy: r.created_by,
  createdAt: r.created_at,
  note: r.note,
});

const toStored = (r: Row): StoredVersion => {
  let data: unknown = null;
  try {
    data = JSON.parse(r.data ?? "null");
  } catch {}
  return { ...toMeta(r), data };
};

export class D1PolicyStore implements PolicyStore {
  constructor(private readonly db: D1Database) {}

  async latest(kind: PolicyKind): Promise<StoredVersion | null> {
    const row = await this.db
      .prepare("SELECT * FROM policy_versions WHERE kind = ? ORDER BY version DESC LIMIT 1")
      .bind(kind)
      .first<Row>();
    return row ? toStored(row) : null;
  }

  async get(kind: PolicyKind, version: number): Promise<StoredVersion | null> {
    const row = await this.db
      .prepare("SELECT * FROM policy_versions WHERE kind = ? AND version = ?")
      .bind(kind, version)
      .first<Row>();
    return row ? toStored(row) : null;
  }

  async list(kind: PolicyKind, limit: number): Promise<VersionMeta[]> {
    const { results } = await this.db
      .prepare(
        "SELECT version, kind, created_by, created_at, note FROM policy_versions WHERE kind = ? ORDER BY version DESC LIMIT ?",
      )
      .bind(kind, limit)
      .all<Row>();
    return results.map(toMeta);
  }

  async append(
    kind: PolicyKind,
    data: unknown,
    meta: { createdBy: string; createdAt: string; note: string; baseVersion: number },
  ): Promise<number | "conflict"> {
    const res = await this.db
      .prepare(
        `INSERT INTO policy_versions (kind, data, created_by, created_at, note)
         SELECT ?1, ?2, ?3, ?4, ?5
         WHERE COALESCE((SELECT MAX(version) FROM policy_versions WHERE kind = ?1), 0) = ?6`,
      )
      .bind(kind, JSON.stringify(data), meta.createdBy, meta.createdAt, meta.note, meta.baseVersion)
      .run();
    if (!res.meta.changes) return "conflict";
    return Number(res.meta.last_row_id);
  }
}
