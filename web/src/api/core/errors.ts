import type { ApiErrorBody, ConflictBody, ValidationBody } from "@server/dashboard/contract";

export type ApiErrorCode = "network" | "auth" | "conflict" | "validation" | "http";

export class ApiError<TBody = unknown> extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: ApiErrorCode = statusToErrorCode(status),
    readonly body: TBody | null = null,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function statusToErrorCode(status: number): ApiErrorCode {
  if (status === 0) return "network";
  if (status === 401 || status === 403) return "auth";
  if (status === 409) return "conflict";
  if (status === 422) return "validation";
  return "http";
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

/** 409 且 body 为空或符合 ConflictBody 结构 */
export function isConflictError(error: unknown): error is ApiError<ConflictBody> {
  if (!isApiError(error) || error.code !== "conflict") return false;
  const { body } = error;
  return body === null || (isObject(body) && (body.latest === null || isObject(body.latest)));
}

/** 422 且 body 为空或符合 ValidationBody 结构 */
export function isValidationError(error: unknown): error is ApiError<ValidationBody> {
  if (!isApiError(error) || error.code !== "validation") return false;
  const { body } = error;
  return body === null || (isObject(body) && Array.isArray(body.issues));
}

/** 网络失败、5xx 和非 ApiError 的异常可重试，4xx 不重试 */
export function isRetryableApiError(error: unknown): boolean {
  if (!isApiError(error)) return true;
  return error.code === "network" || error.status >= 500;
}

export function extractErrorMessage(body: unknown, status: number): string {
  if (isObject(body)) {
    const { error } = body as Partial<ApiErrorBody>;
    if (typeof error === "string" && error) return error;
  }
  return `请求失败（${status}）`;
}
