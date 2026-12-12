import { RAW_DELETE_LIMIT } from "../ports";

export function pendingRawDeletes(db: D1Database, after: string): D1PreparedStatement {
  return db
    .prepare("SELECT r2_key FROM pending_raw_deletes WHERE r2_key > ? ORDER BY r2_key LIMIT ?")
    .bind(after, RAW_DELETE_LIMIT);
}

export async function ackRawDeletes(db: D1Database, keys: readonly string[]): Promise<void> {
  if (!keys.length) return;
  await db
    .prepare("DELETE FROM pending_raw_deletes WHERE r2_key IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(keys))
    .run();
}
