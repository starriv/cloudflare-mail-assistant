import { API_SCOPES, type ApiScope } from "../domain/types";
import type { ApiTokenMeta, CreatedApiToken } from "./contract";

export type { ApiTokenMeta, CreatedApiToken };

export interface ApiPrincipal {
  id: string;
  email: string;
  scopes: readonly ApiScope[];
}

export interface CreateTokenInput {
  name: string;
  scopes: ApiScope[];
  devicePublicKey: string;
  createdBy: string;
  expiresAt?: string | null;
}

export type TokenVerifyResult =
  | { ok: true; principal: ApiPrincipal; rawToken: string; devicePublicKey: string | null }
  | { ok: false; reason: "NOT_FOUND" | "SESSION_ENDED" };

export interface TokenStore {
  create(input: CreateTokenInput, now: Date): Promise<CreatedApiToken>;
  verify(
    rawToken: string,
    now: Date,
    waitUntil?: (promise: Promise<unknown>) => void,
  ): Promise<TokenVerifyResult>;
  list(): Promise<ApiTokenMeta[]>;
  revoke(id: string, now: Date): Promise<boolean>;
}

interface TokenRow {
  id: string;
  name: string;
  token_hash: string;
  token_prefix: string;
  scopes: string;
  device_public_key: string | null;
  created_by: string;
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
}

const LAST_USED_MIN_INTERVAL_MS = 5 * 60_000;

export class D1TokenStore implements TokenStore {
  constructor(
    private readonly db: D1Database,
    private readonly newId: () => string = () => crypto.randomUUID(),
  ) {}

  async create(input: CreateTokenInput, now: Date): Promise<CreatedApiToken> {
    const id = this.newId();
    const rawToken = generateRawToken();
    const tokenHash = await sha256Hex(rawToken);
    const tokenPrefix = rawToken.slice(0, 14);
    const createdAt = now.toISOString();
    const scopes = normalizeScopes(input.scopes);
    const expiresAt = input.expiresAt ?? null;

    await this.db
      .prepare(
        `INSERT INTO api_tokens (
          id, name, token_hash, token_prefix, scopes, device_public_key, created_by, created_at, last_used_at, expires_at, revoked_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL)`,
      )
      .bind(
        id,
        input.name,
        tokenHash,
        tokenPrefix,
        JSON.stringify(scopes),
        input.devicePublicKey,
        input.createdBy,
        createdAt,
        expiresAt,
      )
      .run();

    return {
      id,
      name: input.name,
      token: rawToken,
      tokenPrefix,
      scopes,
      devicePublicKey: input.devicePublicKey,
      createdBy: input.createdBy,
      createdAt,
      lastUsedAt: null,
      expiresAt,
      revokedAt: null,
    };
  }

  async verify(
    rawToken: string,
    now: Date,
    waitUntil?: (promise: Promise<unknown>) => void,
  ): Promise<TokenVerifyResult> {
    const hash = await sha256Hex(rawToken);
    const row = await this.db
      .prepare("SELECT * FROM api_tokens WHERE token_hash = ?")
      .bind(hash)
      .first<TokenRow>();
    if (!row) return { ok: false, reason: "NOT_FOUND" };
    const nowIso = now.toISOString();
    if (row.revoked_at || (row.expires_at && row.expires_at <= nowIso)) {
      return { ok: false, reason: "SESSION_ENDED" };
    }

    const lastMs = row.last_used_at ? Date.parse(row.last_used_at) : Number.NaN;
    const shouldTouch = Number.isNaN(lastMs) || now.getTime() - lastMs >= LAST_USED_MIN_INTERVAL_MS;
    if (shouldTouch) {
      const touchPromise = this.db
        .prepare("UPDATE api_tokens SET last_used_at = ? WHERE id = ?")
        .bind(nowIso, row.id)
        .run()
        .catch(() => undefined);
      if (waitUntil) {
        waitUntil(touchPromise);
      } else {
        await touchPromise;
      }
    }

    return {
      ok: true,
      principal: {
        id: row.id,
        email: row.created_by,
        scopes: parseScopes(row.scopes),
      },
      rawToken,
      devicePublicKey: row.device_public_key ?? null,
    };
  }

  async list(): Promise<ApiTokenMeta[]> {
    const { results } = await this.db
      .prepare("SELECT * FROM api_tokens ORDER BY created_at DESC")
      .all<TokenRow>();
    return results.map(toTokenMeta);
  }

  async revoke(id: string, now: Date): Promise<boolean> {
    const res = await this.db
      .prepare("UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL")
      .bind(now.toISOString(), id)
      .run();
    return (res.meta.changes ?? 0) > 0;
  }
}

export interface ApiAuthDeps {
  tokens: TokenStore;
  now: () => Date;
  waitUntil?: (promise: Promise<unknown>) => void;
}

export type AuthV1Result =
  | { ok: true; principal: ApiPrincipal; rawToken: string; devicePublicKey: string | null }
  | { ok: false; reason: "UNAUTHORIZED" | "SESSION_ENDED" };

export async function authenticateV1(request: Request, deps: ApiAuthDeps): Promise<AuthV1Result> {
  const authHeader = request.headers.get("authorization");
  if (!authHeader) return { ok: false, reason: "UNAUTHORIZED" };
  const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
  if (!match?.[1]) return { ok: false, reason: "UNAUTHORIZED" };

  const res = await deps.tokens.verify(match[1], deps.now(), deps.waitUntil);
  if (!res.ok) {
    return {
      ok: false,
      reason: res.reason === "SESSION_ENDED" ? "SESSION_ENDED" : "UNAUTHORIZED",
    };
  }
  return {
    ok: true,
    principal: res.principal,
    rawToken: res.rawToken,
    devicePublicKey: res.devicePublicKey,
  };
}

export function hasScope(principal: ApiPrincipal, required: ApiScope): boolean {
  return principal.scopes.includes("admin") || principal.scopes.includes(required);
}

function generateRawToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let hex = "";
  for (const b of bytes) hex += b.toString(16).padStart(2, "0");
  return `mt_live_${hex}`;
}

export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  const bytes = new Uint8Array(buf);
  let hex = "";
  for (const b of bytes) hex += b.toString(16).padStart(2, "0");
  return hex;
}

function normalizeScopes(scopes: readonly ApiScope[]): ApiScope[] {
  const valid = new Set<ApiScope>();
  for (const s of scopes) {
    if ((API_SCOPES as readonly string[]).includes(s)) valid.add(s);
  }
  return [...valid];
}

function parseScopes(raw: string): ApiScope[] {
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return normalizeScopes(arr as ApiScope[]);
  } catch {
    return [];
  }
}

function toTokenMeta(row: TokenRow): ApiTokenMeta {
  return {
    id: row.id,
    name: row.name,
    tokenPrefix: row.token_prefix,
    scopes: parseScopes(row.scopes),
    devicePublicKey: row.device_public_key ?? null,
    createdBy: row.created_by,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
  };
}
