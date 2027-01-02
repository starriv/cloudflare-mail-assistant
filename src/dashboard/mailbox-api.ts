import { DRAFT_RECIPIENTS_CHANGED } from "../api/contract";
import { ApiError } from "../api/http";
import { readRawBodyBounded } from "../api/request-signing";
import { dispatchAuthenticatedV1, type V1ApiDeps } from "../api/router";
import { API_SCOPES } from "../domain/types";
import type { AccessIdentity } from "./access";
import type { ApiErrorBody } from "./contract";
import { json, SECURITY_HEADERS } from "./http";

const PREFIX = "/mailbox";
const DEFAULT_JSON_MAX = 1024 * 1024;

export function isDashboardMailboxRoute(route: string): boolean {
  return route === PREFIX || route.startsWith(`${PREFIX}/`);
}

export async function handleDashboardMailboxApi(
  method: string,
  route: string,
  params: URLSearchParams,
  request: Request,
  deps: V1ApiDeps,
  identity: AccessIdentity,
): Promise<Response | null> {
  if (!isDashboardMailboxRoute(route)) return null;
  const subRoute = route.slice(PREFIX.length) || "/";

  try {
    const canHaveBody = method !== "GET" && method !== "HEAD";
    const maxBytes =
      subRoute === "/attachments" && method === "POST" ? deps.maxAttachBytes : DEFAULT_JSON_MAX;
    const bodyBytes = canHaveBody ? await readRawBodyBounded(request, maxBytes) : new Uint8Array(0);

    const res = await dispatchAuthenticatedV1({
      method,
      route: subRoute,
      params,
      request,
      bodyBytes,
      principal: {
        id: `dashboard:${identity.sub || identity.email}`,
        email: identity.email,
        scopes: API_SCOPES,
      },
      deps,
    });

    // Preserve dashboard security headers without CORS wildcard
    const out = new Response(res.body, res);
    out.headers.delete("Access-Control-Allow-Origin");
    out.headers.delete("Access-Control-Allow-Headers");
    out.headers.delete("Access-Control-Expose-Headers");
    out.headers.delete("Access-Control-Allow-Methods");
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
    return out;
  } catch (err) {
    if (err instanceof ApiError) {
      // Avoid 401/403 on business validation so dashboard client doesn't treat it as Access session expiry
      const status = err.status === 401 || err.status === 403 ? 422 : err.status;
      const reason = (err.details as { reason?: unknown } | null)?.reason;
      return json<ApiErrorBody>(
        {
          error: err.message,
          ...(reason === DRAFT_RECIPIENTS_CHANGED ? { reason } : {}),
        },
        status,
      );
    }
    deps.logger.error("dashboard_mailbox_api_failed", {
      method,
      route: subRoute,
      error: String(err),
    });
    return json<ApiErrorBody>({ error: "操作失败，请稍后重试" }, 500);
  }
}
