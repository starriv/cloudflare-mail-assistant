export interface IdempotencyWindow {
  createdAt: string;
  expiresAt: string;
}

export type AcquireIdempotencyResult =
  | ({ kind: "acquired"; retryBinding?: string } & IdempotencyWindow)
  | { kind: "delivery_unknown" }
  | { kind: "replay"; status: number; responseJson: string }
  | { kind: "in_progress" }
  | { kind: "payload_mismatch" };

export interface IdempotencyRequest {
  tokenId: string;
  scope: string;
  key: string;
  requestHash: string;
}

export interface AcquireIdempotencyArgs extends IdempotencyRequest {
  now: Date;
  ttlSeconds?: number;
}

export type IdempotencyClaim = IdempotencyRequest & IdempotencyWindow;

export interface CompleteIdempotencyArgs extends IdempotencyClaim {
  status: number;
  responseJson: string;
}

export interface IdempotencyRepository {
  acquire(args: AcquireIdempotencyArgs): Promise<AcquireIdempotencyResult>;
  complete(args: CompleteIdempotencyArgs): Promise<void>;
  defer(request: IdempotencyClaim, retryBinding: string | null): Promise<void>;
  release(request: IdempotencyClaim): Promise<void>;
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
      return { kind: "acquired", createdAt: nowIso, expiresAt: expiresIso };
    }

    const row = await this.db
      .prepare(
        "SELECT request_hash, state, status, response_json, created_at, expires_at FROM idempotency_keys WHERE token_id = ? AND scope = ? AND key = ?",
      )
      .bind(args.tokenId, args.scope, args.key)
      .first<{
        request_hash: string;
        created_at: string;
        expires_at: string;
        state: "pending" | "completed";
        status: number;
        response_json: string;
      }>();

    if (!row) return { kind: "in_progress" };
    if (row.request_hash !== args.requestHash) return { kind: "payload_mismatch" };
    if (row.state === "completed")
      return { kind: "replay", status: row.status, responseJson: row.response_json };
    if (!row.response_json) return { kind: "in_progress" };

    // pending 的非空响应只存重试凭据指纹，不参与成功重放。旧部署仍视为处理中。
    const { retryBinding } = JSON.parse(row.response_json);
    if (typeof retryBinding !== "string" || !retryBinding) return { kind: "delivery_unknown" };
    // 用原始创建时间和截止时间区分同键同正文的不同窗口，旧请求不能改写新占位。
    const window = { createdAt: row.created_at, expiresAt: row.expires_at };
    const claim = await this.db
      .prepare(
        `UPDATE idempotency_keys SET response_json = ''
       WHERE ${PENDING_CLAIM} AND response_json = ?`,
      )
      .bind(...claimParams({ ...args, ...window }), row.response_json)
      .run();
    return claim.meta.changes
      ? { kind: "acquired", ...window, retryBinding }
      : { kind: "in_progress" };
  }

  async defer(request: IdempotencyClaim, retryBinding: string | null) {
    await this.db
      .prepare(`UPDATE idempotency_keys SET response_json = ? WHERE ${PENDING_CLAIM}`)
      .bind(JSON.stringify({ retryBinding }), ...claimParams(request))
      .run();
  }

  async complete(args: CompleteIdempotencyArgs): Promise<void> {
    await this.db
      .prepare(
        `UPDATE idempotency_keys
         SET state = 'completed', status = ?, response_json = ?
         WHERE ${PENDING_CLAIM}`,
      )
      .bind(args.status, args.responseJson, ...claimParams(args))
      .run();
  }

  async release(request: IdempotencyClaim): Promise<void> {
    await this.db
      .prepare(`DELETE FROM idempotency_keys WHERE ${PENDING_CLAIM}`)
      .bind(...claimParams(request))
      .run();
  }
}

const PENDING_CLAIM = `token_id = ? AND scope = ? AND key = ? AND request_hash = ?
  AND created_at = ? AND expires_at = ? AND state = 'pending'`;

function claimParams(c: IdempotencyClaim) {
  return [c.tokenId, c.scope, c.key, c.requestHash, c.createdAt, c.expiresAt];
}
