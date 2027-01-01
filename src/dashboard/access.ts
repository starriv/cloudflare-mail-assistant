export interface AccessConfig {
  teamDomain: string;
  aud: string;
}

export interface AccessIdentity {
  email: string;
  sub: string;
}

export interface AccessVerifier {
  verify(request: Request): Promise<AccessIdentity | null>;
}

interface Jwk {
  kid: string;
  kty: string;
  n: string;
  e: string;
  alg?: string;
}

export type JwksFetcher = (url: string) => Promise<{ keys: Jwk[] }>;

const defaultFetcher: JwksFetcher = async (url) => {
  const res = await fetch(url, { cf: { cacheTtl: 3600 } } as RequestInit);
  if (!res.ok) throw new Error(`获取 Access 公钥失败：${res.status}`);
  return (await res.json()) as { keys: Jwk[] };
};

const KEY_TTL_MS = 3600_000;
const MIN_REFRESH_MS = 60_000;

export class CloudflareAccessVerifier implements AccessVerifier {
  private keys = new Map<string, CryptoKey>();
  private fetchedAt = 0;
  private inflight: Promise<void> | null = null;
  private readonly issuer: string;

  constructor(
    private readonly config: AccessConfig,
    private readonly fetchJwks: JwksFetcher = defaultFetcher,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.issuer = normalizeTeamDomain(config.teamDomain);
  }

  async verify(request: Request): Promise<AccessIdentity | null> {
    const token =
      request.headers.get("Cf-Access-Jwt-Assertion") ?? readCookie(request, "CF_Authorization");
    if (!token) return null;
    try {
      return await this.verifyToken(token);
    } catch {
      return null;
    }
  }

  async verifyToken(token: string): Promise<AccessIdentity | null> {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [h, p, s] = parts as [string, string, string];
    const header = JSON.parse(b64urlToString(h)) as { alg?: string; kid?: string };
    if (header.alg !== "RS256" || !header.kid) return null;

    const key = await this.key(header.kid);
    if (!key) return null;
    const ok = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key,
      b64urlToBytes(s),
      new TextEncoder().encode(`${h}.${p}`),
    );
    if (!ok) return null;

    const claims = JSON.parse(b64urlToString(p)) as {
      iss?: string;
      aud?: string | string[];
      exp?: number;
      nbf?: number;
      email?: string;
      sub?: string;
    };
    const nowSec = Math.floor(this.now().getTime() / 1000);
    const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (claims.iss !== this.issuer) return null;
    if (!auds.includes(this.config.aud)) return null;
    if (typeof claims.exp !== "number" || claims.exp <= nowSec) return null;
    if (typeof claims.nbf === "number" && claims.nbf > nowSec + 60) return null;
    if (!claims.email) return null;
    return { email: claims.email, sub: claims.sub ?? "" };
  }

  private async key(kid: string): Promise<CryptoKey | null> {
    const age = this.now().getTime() - this.fetchedAt;
    const stale = this.fetchedAt === 0 || age > KEY_TTL_MS;
    const missingCanRefresh = !this.keys.has(kid) && age >= MIN_REFRESH_MS;
    if (stale || missingCanRefresh) await this.refresh();
    return this.keys.get(kid) ?? null;
  }

  private async refresh(): Promise<void> {
    if (this.inflight) return this.inflight;
    this.inflight = this.doRefresh().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async doRefresh(): Promise<void> {
    const { keys } = await this.fetchJwks(`${this.issuer}/cdn-cgi/access/certs`);
    const next = new Map<string, CryptoKey>();
    for (const k of keys) {
      if (k.kty !== "RSA") continue;
      next.set(
        k.kid,
        await crypto.subtle.importKey(
          "jwk",
          { kty: "RSA", n: k.n, e: k.e, alg: "RS256", ext: true },
          { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
          false,
          ["verify"],
        ),
      );
    }
    this.keys = next;
    this.fetchedAt = this.now().getTime();
  }
}

export class LocalDevAccessVerifier implements AccessVerifier {
  constructor(private readonly email: string) {}

  async verify(request: Request): Promise<AccessIdentity | null> {
    const host = new URL(request.url).hostname;
    if (host !== "localhost" && host !== "127.0.0.1") return null;
    return { email: this.email, sub: "local-dev" };
  }
}

export function normalizeTeamDomain(input: string): string {
  let d = input
    .trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "");
  if (!d.includes(".")) d = `${d}.cloudflareaccess.com`;
  return `https://${d}`;
}

export const ACCESS_LOGOUT_PATH = "/cdn-cgi/access/logout";

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

function b64urlToBytes(s: string): Uint8Array {
  const b64 = s
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(s.length / 4) * 4, "=");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64urlToString(s: string): string {
  return new TextDecoder().decode(b64urlToBytes(s));
}
