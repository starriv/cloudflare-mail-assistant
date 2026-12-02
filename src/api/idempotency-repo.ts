export type AcquireIdempotencyResult =
  | { kind: "acquired" }
  | { kind: "replay"; status: number; responseJson: string }
  | { kind: "in_progress" }
  | { kind: "payload_mismatch" };

export interface AcquireIdempotencyArgs {
  tokenId: string;
  scope: string;
  key: string;
  requestHash: string;
  now: Date;
  ttlSeconds?: number;
}

export interface CompleteIdempotencyArgs {
  tokenId: string;
  scope: string;
  key: string;
  status: number;
  responseJson: string;
}

export interface IdempotencyRepository {
  acquire(args: AcquireIdempotencyArgs): Promise<AcquireIdempotencyResult>;
  complete(args: CompleteIdempotencyArgs): Promise<void>;
  release(tokenId: string, scope: string, key: string): Promise<void>;
}

const DEFAULT_IDEMPOTENCY_TTL_SEC = 24 * 3600;

export class D1IdempotencyRepository implements IdempotencyRepository {
  constructor(private readonly db: D1Database) {}

  async acquire(args: AcquireIdempotencyArgs): Promise<AcquireIdempotencyResult> {
    const nowIso = args.now.toISOString();
    const ttl = args.ttlSeconds ?? DEFAULT_IDEMPOTENCY_TTL_SEC;
    const expiresIso = new Date(args.now.getTime() + ttl * 1000).toISOString();

    const [, insertRes] = await this.db.batch([
      this.db
        .prepare(
          "DELETE FROM idempotency_keys WHERE token_id = ? AND scope = ? AND key = ? AND expires_at <= ?",
        )
        .bind(args.tokenId, args.scope, args.key, nowIso),
      this.db
        .prepare(
          `INSERT OR IGNORE INTO idempotency_keys (
            token_id, scope, key, request_hash, state, status, response_json, created_at, expires_at
          ) VALUES (?, ?, ?, ?, 'pending', 0, '', ?, ?)`,
        )
        .bind(args.tokenId, args.scope, args.key, args.requestHash, nowIso, expiresIso),
    ]);

    if ((insertRes?.meta.changes ?? 0) === 1) {
      return { kind: "acquired" };
    }

    const row = await this.db
      .prepare(
        "SELECT request_hash, state, status, response_json FROM idempotency_keys WHERE token_id = ? AND scope = ? AND key = ?",
      )
      .bind(args.tokenId, args.scope, args.key)
      .first<{
        request_hash: string;
        state: "pending" | "completed";
        status: number;
        response_json: string;
      }>();

    if (!row) return { kind: "in_progress" };
    if (row.request_hash !== args.requestHash) return { kind: "payload_mismatch" };
    if (row.state === "pending") return { kind: "in_progress" };
    return { kind: "replay", status: row.status, responseJson: row.response_json };
  }

  async complete(args: CompleteIdempotencyArgs): Promise<void> {
    await this.db
      .prepare(
        `UPDATE idempotency_keys
         SET state = 'completed', status = ?, response_json = ?
         WHERE token_id = ? AND scope = ? AND key = ?`,
      )
      .bind(args.status, args.responseJson, args.tokenId, args.scope, args.key)
      .run();
  }

  async release(tokenId: string, scope: string, key: string): Promise<void> {
    await this.db
      .prepare(
        "DELETE FROM idempotency_keys WHERE token_id = ? AND scope = ? AND key = ? AND state = 'pending'",
      )
      .bind(tokenId, scope, key)
      .run();
  }
}
