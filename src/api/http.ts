import { SECURITY_HEADERS } from "../dashboard/http";

export type ApiErrorCode =
  | "BAD_REQUEST"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "METHOD_NOT_ALLOWED"
  | "CONFLICT"
  | "PAYLOAD_TOO_LARGE"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "VALIDATION_ERROR"
  | "PLAN_RESTRICTED"
  | "MAIL_SEND_FAILED"
  | "AI_ERROR"
  | "SERVICE_UNAVAILABLE"
  | "INTERNAL_ERROR";

export interface V1ErrorBody {
  error: {
    code: ApiErrorCode;
    message: string;
    details?: unknown;
  };
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function apiHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    ...SECURITY_HEADERS,
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers":
      "Authorization, Content-Type, Idempotency-Key, If-Match, X-Mail-Timestamp, X-Mail-Nonce, X-Mail-Signature",
    "Access-Control-Expose-Headers": "X-Request-Id, X-Idempotency-Replayed",
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    ...extra,
  };
}

export function apiJson<T>(data: T, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...apiHeaders(extra),
    },
  });
}

export function apiError(
  status: number,
  code: ApiErrorCode,
  message: string,
  details?: unknown,
): Response {
  return apiJson<V1ErrorBody>(
    {
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
      },
    },
    status,
  );
}

export function preflightResponse(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      ...apiHeaders(),
      "Access-Control-Max-Age": "86400",
    },
  });
}

export function parseJsonBytes(contentType: string | null, bytes: Uint8Array): unknown {
  if (contentType?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") {
    throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type 必须是 application/json");
  }
  if (!bytes.byteLength) {
    throw new ApiError(400, "BAD_REQUEST", "请求体不能为空");
  }
  const text = new TextDecoder().decode(bytes);
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, "BAD_REQUEST", "请求体不是有效的 JSON");
  }
}

export function safeDecodeFilename(
  raw: string | null | undefined,
  fallback = "attachment",
): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  try {
    return (
      decodeURIComponent(trimmed)
        .replace(/[\r\n\0]/g, "_")
        .slice(0, 255) || fallback
    );
  } catch {
    return trimmed.replace(/[\r\n\0]/g, "_").slice(0, 255) || fallback;
  }
}
