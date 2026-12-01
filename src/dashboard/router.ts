import type { Logger } from "../lib/logger";
import { ACCESS_LOGOUT_PATH, type AccessIdentity, type AccessVerifier } from "./access";
import type { ApiErrorBody, MeResponse, MessagesResponse, StatsResponse } from "./contract";
import { toDetailDto, toListItemDto } from "./dto";
import { json, SECURITY_HEADERS, text, withHeaders } from "./http";
import { handlePolicyApi, type PolicyApiDeps } from "./policy-api";
import { parseMessageQuery, parseStatsQuery, rangeStart } from "./query";
import { type DashboardRepository, tzOffsetMinutes } from "./repository";
import { handleTelegramApi, type TelegramApiDeps } from "./telegram-api";

export interface RawReader {
  get(key: string): Promise<ReadableStream | null>;
}

export interface DashboardDeps {
  access: AccessVerifier | null;
  repo: DashboardRepository;
  raw: RawReader;
  assets: { fetch(request: Request): Promise<Response> };
  policy?: PolicyApiDeps;
  telegram?: TelegramApiDeps;
  timezone: string;
  logger: Logger;
  now: () => Date;
}

const BASE = "/dashboard";

const APP_PAGES = new Set([`${BASE}/`, `${BASE}/messages`, `${BASE}/rules`, `${BASE}/settings`]);

const HASHED_ASSET = /^\/dashboard\/assets\/[^/]+-[\w-]{8,}\.(?:js|css|woff2?|svg|png)$/;

// Base UI 浮层定位依赖内联样式；脚本严格限制同源
const APP_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'";

const READ_METHODS = new Set(["GET", "HEAD"]);
const WRITE_METHODS = new Set(["POST", "PUT"]);

export async function handleDashboard(
  request: Request,
  deps: DashboardDeps,
): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path !== BASE && !path.startsWith(`${BASE}/`)) return null;

  if (path === BASE) return redirect(`${BASE}/`);
  if (!deps.access) {
    return text(
      "看板未启用：请在 wrangler.jsonc 中配置 ACCESS_TEAM_DOMAIN 和 ACCESS_AUD，并为该地址开启 Cloudflare Access。",
      503,
    );
  }

  const identity = await deps.access.verify(request);
  const isApi = path.startsWith(`${BASE}/api/`);
  if (!identity) {
    deps.logger.warn("dashboard_access_denied", { path });
    if (isApi) return json<ApiErrorBody>({ error: "需要通过 Cloudflare Access 登录" }, 403);
    return text("需要通过 Cloudflare Access 登录。请确认已为这个地址开启 Cloudflare Access。", 403);
  }

  const method = request.method.toUpperCase();
  const isWrite = WRITE_METHODS.has(method);
  if (!READ_METHODS.has(method) && !(isApi && isWrite)) {
    return withHeaders(new Response("Method not allowed", { status: 405 }));
  }
  if (isWrite && !sameOrigin(request, url)) {
    deps.logger.warn("dashboard_cross_origin_write", { path });
    return json<ApiErrorBody>({ error: "拒绝跨站请求" }, 403);
  }

  if (isApi) {
    try {
      const route = path.slice(`${BASE}/api`.length);
      if (deps.policy) {
        const res = await handlePolicyApi(method, route, request, deps.policy, identity);
        if (res) return res;
      }
      if (deps.telegram) {
        const res = await handleTelegramApi(method, route, request, deps.telegram);
        if (res) return res;
      }
      if (isWrite) return json<ApiErrorBody>({ error: "Method not allowed" }, 405);
      return await readApi(route, url.searchParams, deps, identity);
    } catch (err) {
      deps.logger.error("dashboard_api_failed", { path, error: String(err) });
      return json<ApiErrorBody>({ error: "读取数据失败，请稍后重试" }, 500);
    }
  }

  const assetRequest = APP_PAGES.has(path)
    ? new Request(new URL(`${BASE}/`, url), request)
    : request;
  const res = await deps.assets.fetch(assetRequest);
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  out.headers.set("Content-Security-Policy", APP_CSP);
  if (res.ok && HASHED_ASSET.test(path)) {
    out.headers.set("Cache-Control", "private, max-age=31536000, immutable");
  }
  return out;
}

function sameOrigin(request: Request, url: URL): boolean {
  return request.headers.get("origin") === url.origin;
}

async function readApi(
  route: string,
  params: URLSearchParams,
  deps: DashboardDeps,
  identity: AccessIdentity,
): Promise<Response> {
  const now = deps.now();

  if (route === "/me") {
    return json<MeResponse>({ email: identity.email, logoutUrl: ACCESS_LOGOUT_PATH });
  }

  if (route === "/stats") {
    const { range } = parseStatsQuery(params);
    const stats = await deps.repo.stats(
      rangeStart(range, now),
      tzOffsetMinutes(deps.timezone, now),
    );
    return json<StatsResponse>({
      range,
      timezone: deps.timezone,
      generatedAt: now.toISOString(),
      ...stats,
    });
  }

  if (route === "/messages") {
    const query = parseMessageQuery(params);
    const page = await deps.repo.list(query, rangeStart(query.range, now));
    return json<MessagesResponse>({
      items: page.items.map(toListItemDto),
      nextCursor: page.nextCursor,
    });
  }

  const m = /^\/messages\/([0-9a-f-]{8,64})(\/raw)?$/i.exec(route);
  if (m?.[1]) {
    const record = await deps.repo.get(m[1]);
    if (!record) return json<ApiErrorBody>({ error: "记录不存在或已过期清理" }, 404);
    if (!m[2]) return json(toDetailDto(record));

    if (!record.rawKey) return json<ApiErrorBody>({ error: "这封邮件没有归档原文" }, 404);
    const body = await deps.raw.get(record.rawKey);
    if (!body) return json<ApiErrorBody>({ error: "原文已过期删除" }, 404);
    return withHeaders(
      new Response(body, {
        headers: {
          "Content-Type": "message/rfc822",
          "Content-Disposition": `attachment; filename="${record.id}.eml"`,
        },
      }),
    );
  }

  return json<ApiErrorBody>({ error: "Not found" }, 404);
}

function redirect(location: string): Response {
  return new Response(null, { status: 303, headers: { Location: location } });
}
