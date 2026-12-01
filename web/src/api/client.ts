import type {
  ApiErrorBody,
  DetailDto,
  MeResponse,
  MessagesResponse,
  PolicyKind,
  RangeKey,
  RulesResponse,
  SaveRequest,
  SaveResponse,
  SettingsResponse,
  StatsResponse,
  TelegramChatsResponse,
  TelegramStatusResponse,
  TelegramTestResponse,
  TestRunRequest,
  TestRunResponse,
  VersionResponse,
  VersionsResponse,
} from "@server/dashboard/contract";
import type { Filters } from "@/lib/url-state";

export const API_BASE = "/dashboard/api";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown = null,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const RELOAD_KEY = "mail-assistant:access-reload";

function reloadForLogin(): boolean {
  const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
  if (Date.now() - last < 60_000) return false;
  sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  window.location.reload();
  return true;
}

async function request<T>(
  method: "GET" | "PUT" | "POST",
  path: string,
  opts: { signal?: AbortSignal | undefined; body?: unknown } = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        Accept: "application/json",
        ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      credentials: "same-origin",
      signal: opts.signal ?? null,
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    });
  } catch (err) {
    if (opts.signal?.aborted) throw err;
    throw new ApiError("网络连接失败，检查网络后重试", 0);
  }
  if (res.status === 401 || res.status === 403) {
    const reloading = reloadForLogin();
    throw new ApiError(reloading ? "登录已过期，正在重新登录…" : "没有访问权限", res.status);
  }
  const body = (await res.json().catch(() => null)) as (T & Partial<ApiErrorBody>) | null;
  if (!res.ok || body === null) {
    throw new ApiError(body?.error ?? `请求失败（${res.status}）`, res.status, body);
  }
  return body;
}

const getJson = <T>(path: string, signal?: AbortSignal) => request<T>("GET", path, { signal });

function messageParams(filters: Filters, cursor?: string | null): URLSearchParams {
  const p = new URLSearchParams({ range: filters.range });
  if (filters.q) p.set("q", filters.q);
  if (filters.action) p.set("action", filters.action);
  if (filters.category) p.set("category", filters.category);
  if (filters.escalated) p.set("escalated", "1");
  if (cursor) p.set("cursor", cursor);
  return p;
}

export const api = {
  me: (signal?: AbortSignal) => getJson<MeResponse>("/me", signal),
  stats: (range: RangeKey, signal?: AbortSignal) =>
    getJson<StatsResponse>(`/stats?range=${range}`, signal),
  messages: (filters: Filters, cursor: string | null, signal?: AbortSignal) =>
    getJson<MessagesResponse>(`/messages?${messageParams(filters, cursor)}`, signal),
  message: (id: string, signal?: AbortSignal) =>
    getJson<DetailDto>(`/messages/${encodeURIComponent(id)}`, signal),
  rawUrl: (id: string) => `${API_BASE}/messages/${encodeURIComponent(id)}/raw`,
  settings: (signal?: AbortSignal) => getJson<SettingsResponse>("/settings", signal),
  rules: (signal?: AbortSignal) => getJson<RulesResponse>("/rules", signal),
  versions: (kind: PolicyKind, signal?: AbortSignal) =>
    getJson<VersionsResponse>(`/${kind}/versions`, signal),
  version: <K extends PolicyKind>(kind: K, v: number, signal?: AbortSignal) =>
    getJson<VersionResponse<K>>(`/${kind}/versions/${v}`, signal),
  save: (kind: PolicyKind, body: SaveRequest) => request<SaveResponse>("PUT", `/${kind}`, { body }),
  testRun: (body: TestRunRequest) => request<TestRunResponse>("POST", "/rules/test", { body }),
  telegramStatus: (signal?: AbortSignal) => getJson<TelegramStatusResponse>("/telegram", signal),
  telegramChats: () => getJson<TelegramChatsResponse>("/telegram/chats"),
  telegramTest: (kind: "summary" | "digest") =>
    request<TelegramTestResponse>("POST", "/telegram/test", { body: { kind } }),
};
