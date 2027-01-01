import type { V1ApiDeps } from "../api/router";
import type { Logger } from "../lib/logger";
import type { OutboundSettings } from "../outbound/settings";
import { ACCESS_LOGOUT_PATH, type AccessIdentity, type AccessVerifier } from "./access";
import { accessRequiredPage } from "./access-page";
import type {
  ApiErrorBody,
  DeleteMessagesResponse,
  MeResponse,
  MessagesResponse,
  StatsResponse,
} from "./contract";
import { toDetailDto, toListItemDto } from "./dto";
import { BadRequest, json, readJson, SECURITY_HEADERS, text, withHeaders } from "./http";
import { handleDashboardMailboxApi, isDashboardMailboxRoute } from "./mailbox-api";
import { handleOutboundApi } from "./outbound-api";
import { handlePolicyApi, type PolicyApiDeps } from "./policy-api";
import { parseMessageQuery, parseStatsQuery, rangeStart } from "./query";
import { type DashboardRepository, tzOffsetMinutes } from "./repository";
import { handleResendOAuth } from "./resend-oauth";
import { handleTelegramApi, type TelegramApiDeps } from "./telegram-api";
import { handleTokensApi, type TokensApiDeps } from "./tokens-api";

export interface RawReader {
  get(key: string): Promise<ReadableStream | null>;
  delete?(keys: string[]): Promise<void>;
}

export interface DashboardDeps {
  access: AccessVerifier | null;
  repo: DashboardRepository;
  raw: RawReader;
  assets: { fetch(request: Request): Promise<Response> };
  policy?: PolicyApiDeps;
  outbound?: OutboundSettings;
  waitUntil?: (task: Promise<unknown>) => void;
  telegram?: TelegramApiDeps;
  tokens?: TokensApiDeps;
  /** 惰性构建 App API 依赖（需要读取 Settings），只在命中 /mailbox 路由时调用 */
  mailbox?: () => Promise<V1ApiDeps>;
  timezone: string;
  logger: Logger;
  now: () => Date;
}

const BASE = "/dashboard";

const APP_PAGES = new Set([
  `${BASE}/`,
  `${BASE}/glance`,
  `${BASE}/messages`,
  `${BASE}/sent`,
  `${BASE}/rules`,
  `${BASE}/settings`,
]);

const LAUNCH_INBOX = `${BASE}/api/mailbox/messages?view=focus&direction=inbound`;
const HASHED_ASSET = /^\/dashboard\/assets\/[^/]+-[\w-]{8,}\.(?:js|css|woff2?|svg|png)$/;
const REVALIDATED_ASSET =
  /^\/dashboard\/(?:sw\.js|theme-init\.js|manifest\.webmanifest|favicon\.svg|apple-touch-icon\.png|offline\/(?:retry\.js)?|icons\/[\w-]+\.png)$/;

// Base UI 浮层定位依赖内联样式；脚本严格限制同源；图片允许 https 以支持用户手动放行的邮件配图
const APP_CSP =
  "default-src 'self'; script-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'";

const READ_METHODS = new Set(["GET", "HEAD"]);
const WRITE_METHODS = new Set(["POST", "PUT", "DELETE"]);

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
    if (APP_PAGES.has(path) && READ_METHODS.has(request.method)) return accessRequiredPage(request);
    return text("需要通过 Cloudflare Access 登录", 403);
  }

  const method = request.method.toUpperCase();
  const isMailbox = path.startsWith(`${BASE}/api/mailbox/`);
  const isWrite = WRITE_METHODS.has(method) || (isMailbox && method === "PATCH");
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
      if (route === "/outbound" && deps.outbound) {
        return await handleOutboundApi(request, deps.outbound);
      }
      if (route.startsWith("/outbound/resend/") && deps.outbound && deps.policy) {
        const task = handleResendOAuth(
          request,
          deps.outbound,
          deps.policy.readonly.senderAddress,
          identity,
          deps.now(),
        );
        // Keep cleanup and revocation alive if the tab closes during provisioning.
        if (method === "GET") deps.waitUntil?.(task.catch(() => undefined));
        return await task;
      }
      if (deps.policy) {
        const res = await handlePolicyApi(method, route, request, deps.policy, identity);
        if (res) return res;
      }
      if (deps.telegram) {
        const res = await handleTelegramApi(method, route, request, deps.telegram);
        if (res) return res;
      }
      if (deps.tokens) {
        const res = await handleTokensApi(method, route, request, deps.tokens, identity);
        if (res) return res;
      }
      if (deps.mailbox && isDashboardMailboxRoute(route)) {
        const res = await handleDashboardMailboxApi(
          method,
          route,
          url.searchParams,
          request,
          await deps.mailbox(),
          identity,
        );
        if (res) return res;
      }
      if (isWrite) {
        const res = await handleMessageWrite(method, route, request, deps, identity);
        if (res) return res;
        return json<ApiErrorBody>({ error: "Method not allowed" }, 405);
      }
      return await readApi(route, url.searchParams, deps, identity);
    } catch (err) {
      if (err instanceof BadRequest) return json<ApiErrorBody>({ error: err.message }, err.status);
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
  if (res.ok && path === `${BASE}/messages` && !url.search && request.headers.has("Sec-CH-UA")) {
    out.headers.set("Link", `<${LAUNCH_INBOX}>; rel=preload; as=fetch; crossorigin=anonymous`);
  }
  if (res.ok || res.status === 304) {
    if (HASHED_ASSET.test(path)) {
      out.headers.set("Cache-Control", "private, max-age=31536000, immutable");
    } else if (REVALIDATED_ASSET.test(path)) {
      out.headers.set("Cache-Control", "private, no-cache");
    }
  }
  return out;
}

function sameOrigin(request: Request, url: URL): boolean {
  return request.headers.get("origin") === url.origin;
}

const MESSAGE_ID_PATTERN = /^[0-9a-f-]{8,64}$/i;
const MAX_BATCH_DELETE = 100;

async function handleMessageWrite(
  method: string,
  route: string,
  request: Request,
  deps: DashboardDeps,
  identity: AccessIdentity,
): Promise<Response | null> {
  if (method === "DELETE") {
    const m = /^\/messages\/([0-9a-f-]{8,64})$/i.exec(route);
    if (!m?.[1]) return null;
    const { deleted, rawKeys } = await deps.repo.delete([m[1]]);
    if (!deleted) return json<ApiErrorBody>({ error: "记录不存在或已过期清理" }, 404);
    await deleteRawBestEffort(deps, rawKeys);
    deps.logger.info("messages_deleted", { count: deleted, by: identity.email });
    return json<DeleteMessagesResponse>({ deleted });
  }

  if (method === "POST" && route === "/messages/delete") {
    const body = (await readJson(request)) as Record<string, unknown> | null;
    const rawIds = body?.ids;
    if (!Array.isArray(rawIds) || rawIds.length === 0 || rawIds.length > MAX_BATCH_DELETE) {
      throw new BadRequest(`请选择 1 到 ${MAX_BATCH_DELETE} 条收信记录`);
    }
    const ids = rawIds.filter(
      (id): id is string => typeof id === "string" && MESSAGE_ID_PATTERN.test(id),
    );
    if (ids.length !== rawIds.length) {
      throw new BadRequest("包含无效的邮件 ID");
    }
    const { deleted, rawKeys } = await deps.repo.delete(ids);
    await deleteRawBestEffort(deps, rawKeys);
    deps.logger.info("messages_deleted", { count: deleted, by: identity.email });
    return json<DeleteMessagesResponse>({ deleted });
  }

  return null;
}

async function deleteRawBestEffort(deps: DashboardDeps, keys: string[]): Promise<void> {
  if (!keys.length || !deps.raw.delete) return;
  try {
    await deps.raw.delete(keys);
  } catch (err) {
    deps.logger.warn("raw_delete_failed", { count: keys.length, error: String(err) });
  }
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
