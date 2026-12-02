import type { Logger } from "../lib/logger";
import { ApiError } from "./http";

export const SIG_VERSION = "MAIL-SIG-V1";
export const SIG_HEADER_TIMESTAMP = "X-Mail-Timestamp";
export const SIG_HEADER_NONCE = "X-Mail-Nonce";
export const SIG_HEADER_SIGNATURE = "X-Mail-Signature";

export const MAX_CLOCK_SKEW_SEC = 300;
export const NONCE_TTL_BUFFER_SEC = 60;
export const EMPTY_BODY_SHA256_B64URL = "47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU";

const TIMESTAMP_RE = /^(0|[1-9]\d*)$/;
const NONCE_RE = /^[A-Za-z0-9_-]{16,64}$/;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

export type SignatureErrorReason =
  | "SIGNATURE_MISSING"
  | "SIGNATURE_INVALID"
  | "CLOCK_SKEW"
  | "NONCE_REPLAYED"
  | "DEVICE_BINDING_REQUIRED"
  | "SESSION_ENDED"
  | "SIGNATURE_CHECK_UNAVAILABLE";

export interface NonceStore {
  /**
   * 原子记录一个 nonce。如果该 tokenId 下尚未存在，则记录并返回 true；
   * 如果已使用过，返回 false。底层存储不可用时抛出异常（调用方须 fail-closed）。
   */
  consume(tokenId: string, nonce: string, expiresAtSec: number): Promise<boolean>;
}

export class D1NonceStore implements NonceStore {
  constructor(private readonly db: D1Database) {}

  async consume(tokenId: string, nonce: string, expiresAtSec: number): Promise<boolean> {
    const res = await this.db
      .prepare(
        "INSERT OR IGNORE INTO signature_nonces (token_id, nonce, expires_at) VALUES (?, ?, ?)",
      )
      .bind(tokenId, nonce, expiresAtSec)
      .run();
    return (res.meta.changes ?? 0) === 1;
  }

  async purgeExpired(nowSec: number): Promise<number> {
    const res = await this.db
      .prepare("DELETE FROM signature_nonces WHERE expires_at <= ?")
      .bind(nowSec)
      .run();
    return res.meta.changes ?? 0;
  }
}

export function encodeBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeBase64Url(input: string): Uint8Array | null {
  if (!input || !BASE64URL_RE.test(input)) return null;
  const padLen = (4 - (input.length % 4)) % 4;
  if (padLen === 3) return null;
  const b64 = input.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(padLen);
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export async function sha256Base64Url(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  if (bytes.byteLength === 0) return EMPTY_BODY_SHA256_B64URL;
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return encodeBase64Url(new Uint8Array(digest));
}

export async function importDevicePublicKey(base64UrlKey: string): Promise<CryptoKey | null> {
  const bytes = decodeBase64Url(base64UrlKey);
  if (bytes?.byteLength !== 65 || bytes[0] !== 0x04) return null;
  try {
    return await crypto.subtle.importKey(
      "raw",
      bytes,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
  } catch {
    return null;
  }
}

export interface CanonicalInput {
  method: string;
  target: string;
  timestamp: string;
  nonce: string;
  bodySha256: string;
  tokenSha256: string;
}

export function buildCanonicalString(input: CanonicalInput): string {
  return [
    SIG_VERSION,
    input.method.toUpperCase(),
    input.target,
    input.timestamp,
    input.nonce,
    input.bodySha256,
    input.tokenSha256,
  ].join("\n");
}

export interface VerifySignatureArgs {
  request: Request;
  tokenId: string;
  rawToken: string;
  devicePublicKey: string | null;
  nonceStore: NonceStore;
  maxBodyBytes: number;
  now: Date;
  requestId: string;
  logger: Logger;
}

export interface VerifySignatureResult {
  bodyBytes: Uint8Array;
}

export async function verifyRequestSignature(
  args: VerifySignatureArgs,
): Promise<VerifySignatureResult> {
  const {
    request,
    tokenId,
    rawToken,
    devicePublicKey,
    nonceStore,
    maxBodyBytes,
    now,
    requestId,
    logger,
  } = args;

  if (!devicePublicKey) {
    logger.warn("sig_device_binding_required", { requestId, tokenId });
    throw sigError(401, "DEVICE_BINDING_REQUIRED", "该令牌未绑定设备密钥，请重新绑定");
  }

  const tsHeader = request.headers.get(SIG_HEADER_TIMESTAMP);
  const nonceHeader = request.headers.get(SIG_HEADER_NONCE);
  const sigHeader = request.headers.get(SIG_HEADER_SIGNATURE);

  if (!tsHeader || !nonceHeader || !sigHeader) {
    logger.warn("sig_missing", { requestId, tokenId });
    throw sigError(401, "SIGNATURE_MISSING", "缺少必要的请求签名头");
  }

  if (!TIMESTAMP_RE.test(tsHeader) || !NONCE_RE.test(nonceHeader)) {
    logger.warn("sig_header_format_invalid", { requestId, tokenId });
    throw sigError(401, "SIGNATURE_INVALID", "请求签名无效");
  }

  const sigBytes = decodeBase64Url(sigHeader);
  if (sigBytes?.byteLength !== 64) {
    logger.warn("sig_bytes_invalid", { requestId, tokenId });
    throw sigError(401, "SIGNATURE_INVALID", "请求签名无效");
  }

  const nowSec = Math.floor(now.getTime() / 1000);
  const ts = Number(tsHeader);
  if (!Number.isSafeInteger(ts) || Math.abs(nowSec - ts) > MAX_CLOCK_SKEW_SEC) {
    logger.warn("sig_clock_skew", { requestId, tokenId, ts, nowSec });
    throw sigError(401, "CLOCK_SKEW", "请求时间戳超出允许偏差范围，请校正时钟后重新签名", {
      server_time: String(nowSec),
    });
  }

  const publicKey = await importDevicePublicKey(devicePublicKey);
  if (!publicKey) {
    logger.error("sig_stored_key_corrupt", { requestId, tokenId });
    throw sigError(401, "DEVICE_BINDING_REQUIRED", "已绑定的设备公钥无效，请重新绑定");
  }

  const bodyBytes = await readRawBodyBounded(request, maxBodyBytes);
  const url = new URL(request.url);
  const target = `${url.pathname}${url.search}`;
  const [bodySha256, tokenSha256] = await Promise.all([
    sha256Base64Url(bodyBytes),
    sha256Base64Url(rawToken),
  ]);

  const canonical = buildCanonicalString({
    method: request.method.toUpperCase(),
    target,
    timestamp: tsHeader,
    nonce: nonceHeader,
    bodySha256,
    tokenSha256,
  });

  const valid = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    publicKey,
    sigBytes,
    new TextEncoder().encode(canonical),
  );
  if (!valid) {
    logger.warn("sig_verify_failed", { requestId, tokenId, method: request.method, target });
    throw sigError(401, "SIGNATURE_INVALID", "请求签名无效");
  }

  const expiresAtSec = ts + MAX_CLOCK_SKEW_SEC + NONCE_TTL_BUFFER_SEC;
  let consumed: boolean;
  try {
    consumed = await nonceStore.consume(tokenId, nonceHeader, expiresAtSec);
  } catch (err) {
    logger.error("sig_nonce_store_unavailable", { requestId, tokenId, error: String(err) });
    throw sigError(503, "SIGNATURE_CHECK_UNAVAILABLE", "防重放校验服务暂时不可用，请稍后重试");
  }

  if (!consumed) {
    logger.warn("sig_nonce_replayed", { requestId, tokenId });
    throw sigError(401, "NONCE_REPLAYED", "请求随机串已被使用，请重新生成随机串并签名");
  }

  return { bodyBytes };
}

function sigError(
  status: 401 | 503,
  reason: SignatureErrorReason,
  message: string,
  metadata?: Record<string, string>,
): ApiError {
  return new ApiError(status, status === 503 ? "SERVICE_UNAVAILABLE" : "UNAUTHORIZED", message, {
    reason,
    ...(metadata ? { metadata } : {}),
  });
}

export async function readRawBodyBounded(request: Request, maxBytes: number): Promise<Uint8Array> {
  if (!request.body) return new Uint8Array(0);
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > maxBytes) {
    throw new ApiError(413, "PAYLOAD_TOO_LARGE", "已签名请求的请求体超出大小上限");
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new ApiError(413, "PAYLOAD_TOO_LARGE", "已签名请求的请求体超出大小上限");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}
