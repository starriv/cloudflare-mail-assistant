import { ApiError, extractErrorMessage, statusToErrorCode } from "./errors";

export const API_BASE = "/dashboard/api";

type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type QueryParams = Record<string, string | number | boolean | null | undefined>;

export interface RequestOptions {
  params?: QueryParams | undefined;
  body?: unknown;
  rawBody?: BodyInit | undefined;
  headers?: Record<string, string> | undefined;
  signal?: AbortSignal | undefined;
}

type ReadOptions = Omit<RequestOptions, "body" | "rawBody">;

export interface HttpClientConfig {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  onUnauthorized?: (status: 401 | 403) => boolean;
}

export interface HttpClient {
  url: (path: string, params?: QueryParams) => string;
  get: <T>(path: string, options?: ReadOptions) => Promise<T>;
  post: <T>(path: string, body?: unknown, options?: ReadOptions) => Promise<T>;
  put: <T>(path: string, body?: unknown, options?: ReadOptions) => Promise<T>;
  patch: <T>(path: string, body?: unknown, options?: ReadOptions) => Promise<T>;
  delete: <T>(path: string, options?: ReadOptions) => Promise<T>;
  postRaw: <T>(path: string, rawBody: BodyInit, options?: ReadOptions) => Promise<T>;
}

const RELOAD_KEY = "mail-assistant:access-reload";
const RELOAD_COOLDOWN_MS = 60_000;

function reloadForLogin(): boolean {
  if (typeof window === "undefined" || typeof sessionStorage === "undefined") return false;
  const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
  if (Date.now() - last < RELOAD_COOLDOWN_MS) return false;
  sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  window.location.reload();
  return true;
}

/** 跳过空字符串、null、undefined；布尔值编码为 1/0 */
export function buildQueryString(params?: QueryParams): string {
  if (!params) return "";
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, typeof value === "boolean" ? (value ? "1" : "0") : String(value));
  }
  const str = search.toString();
  return str ? `?${str}` : "";
}

export function createHttpClient(config: HttpClientConfig): HttpClient {
  const fetchFn = config.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const onUnauthorized = config.onUnauthorized ?? reloadForLogin;

  const url = (path: string, params?: QueryParams) =>
    `${config.baseUrl}${path}${buildQueryString(params)}`;

  const request = async <T>(
    method: HttpMethod,
    path: string,
    options: RequestOptions = {},
  ): Promise<T> => {
    const hasJsonBody = options.body !== undefined;
    const hasRawBody = options.rawBody !== undefined;

    let res: Response;
    try {
      res = await fetchFn(url(path, options.params), {
        method,
        headers: {
          Accept: "application/json",
          ...(hasJsonBody ? { "Content-Type": "application/json" } : {}),
          ...(options.headers ?? {}),
        },
        credentials: "same-origin",
        signal: options.signal ?? null,
        ...(hasJsonBody
          ? { body: JSON.stringify(options.body) }
          : hasRawBody
            ? { body: options.rawBody }
            : {}),
      });
    } catch (err) {
      if (options.signal?.aborted) throw err;
      throw new ApiError("网络连接失败，检查网络后重试", 0, "network");
    }

    if (res.status === 401 || res.status === 403) {
      const reloading = onUnauthorized(res.status);
      throw new ApiError(
        reloading ? "登录已过期，正在重新登录…" : "没有访问权限",
        res.status,
        "auth",
      );
    }

    const body = (await res.json().catch(() => null)) as T | null;
    if (!res.ok || body === null) {
      throw new ApiError(
        extractErrorMessage(body, res.status),
        res.status,
        statusToErrorCode(res.status),
        body,
      );
    }
    return body;
  };

  return {
    url,
    get: <T>(path: string, options?: ReadOptions) => request<T>("GET", path, options),
    post: <T>(path: string, body?: unknown, options?: ReadOptions) =>
      request<T>("POST", path, { ...options, body }),
    put: <T>(path: string, body?: unknown, options?: ReadOptions) =>
      request<T>("PUT", path, { ...options, body }),
    patch: <T>(path: string, body?: unknown, options?: ReadOptions) =>
      request<T>("PATCH", path, { ...options, body }),
    delete: <T>(path: string, options?: ReadOptions) => request<T>("DELETE", path, options),
    postRaw: <T>(path: string, rawBody: BodyInit, options?: ReadOptions) =>
      request<T>("POST", path, { ...options, rawBody }),
  };
}

export const http = createHttpClient({ baseUrl: API_BASE });
