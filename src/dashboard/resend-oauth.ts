import { z } from "zod";
import { encodeBase64Url, sha256Base64Url } from "../api/request-signing";
import { domainOf } from "../lib/address";
import { RESEND_API, resendRequest, SetupError, setupResend } from "../outbound/resend-setup";
import { isLoopback, type ResendResult } from "../outbound/schema";
import type { OutboundSettings } from "../outbound/settings";
import { type AccessIdentity, readCookie } from "./access";
import { BadRequest, json, readJson, withHeaders } from "./http";

const CALLBACK = "/dashboard/api/outbound/resend/callback";
const TTL = 600;
const client = z.object({ client_id: z.string().min(1), client_secret: z.string().min(1) });
const session = client.extend({
  verifier: z.string(),
  baseVersion: z.number().int(),
  expires: z.number(),
});
type Session = z.infer<typeof session>;

interface Context {
  url: URL;
  settings: OutboundSettings;
  domain: string;
  identity: AccessIdentity;
  now: Date;
}

// Bind the encrypted cookie to this browser flow, Access identity, mailbox and exact origin.
// The state in the URL carries no client credentials and is authenticated by AES-GCM.
function binding(ctx: Context, state: string) {
  return JSON.stringify([ctx.url.origin, ctx.identity.sub, ctx.identity.email, ctx.domain, state]);
}

function cookieName(url: URL) {
  return url.protocol === "https:" ? "__Host-resend-setup" : "resend-setup";
}

function cookie(url: URL, value: string) {
  const attrs = url.protocol === "https:" ? "Secure; Path=/" : `Path=${CALLBACK}`;
  return `${cookieName(url)}=${value}; HttpOnly; SameSite=Lax; ${attrs}; Max-Age=${value ? TTL : 0}`;
}

async function start(request: Request, ctx: Context) {
  const input = z
    .strictObject({ baseVersion: z.number().int().nonnegative() })
    .safeParse(await readJson(request));
  if (!input.success) throw new BadRequest("Invalid version");
  if (!(await ctx.settings.setupReady()))
    return json({ error: "migration", migrations: ["0004", "0005"] }, 503);
  const { status } = await ctx.settings.read();
  if (status.version !== input.data.baseVersion)
    return json({ error: "conflict", latest: null }, 409);
  if (!status.canStoreKey) return json({ error: "locked" }, 503);
  const redirect_uri = ctx.url.origin + CALLBACK;
  const state = encodeBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const verifier = encodeBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const scope = "full_access";
  try {
    const registered = client.parse(
      await resendRequest("/oauth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_name: "Cloudflare Mail",
          redirect_uris: [redirect_uri],
          scope,
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: "client_secret_post",
        }),
      }),
    );
    const pending: Session = {
      ...registered,
      verifier,
      baseVersion: status.version,
      expires: ctx.now.getTime() + TTL * 1000,
    };
    const sealed = await ctx.settings.sealSession(JSON.stringify(pending), binding(ctx, state));
    const params = new URLSearchParams({
      client_id: registered.client_id,
      redirect_uri,
      scope,
      state,
      response_type: "code",
      code_challenge: await sha256Base64Url(verifier),
      code_challenge_method: "S256",
    });
    return withHeaders(json({ url: `${RESEND_API}/oauth/authorize?${params}` }), {
      "Set-Cookie": cookie(ctx.url, sealed),
    });
  } catch {
    return json({ error: "registration" }, 502);
  }
}

function oauth(path: string, pending: Session, data: Record<string, string>) {
  const { client_id, client_secret } = pending;
  return resendRequest(path, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id, client_secret, ...data }).toString(),
  });
}

async function revoke(pending: Session, token: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await oauth("/oauth/revoke", pending, { token, token_type_hint: "refresh_token" });
      return true;
    } catch {
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  return false;
}

async function finish(ctx: Context, pending: Session, code: string) {
  if (!(await ctx.settings.setupReady())) return redirect(ctx.url, "migration");
  let tokens: unknown;
  try {
    tokens = await oauth("/oauth/token", pending, {
      grant_type: "authorization_code",
      redirect_uri: ctx.url.origin + CALLBACK,
      code_verifier: pending.verifier,
      code,
    });
  } catch (error) {
    // 只有明确拒绝才能排除授权已经签发。没有 refresh_token 时无法代用户撤销。
    return redirect(ctx.url, "failed", error instanceof SetupError);
  }
  const refresh = z.object({ refresh_token: z.string().min(1) }).safeParse(tokens);
  if (!refresh.success) return redirect(ctx.url, "failed", false);
  let result: ResendResult = "failed";
  let revoked = false;
  try {
    const grant = z
      .object({ scope: z.string().optional(), access_token: z.string().min(1) })
      .parse(tokens);
    const endpoint = isLoopback(ctx.url.hostname) ? null : `${ctx.url.origin}/webhooks/resend`;
    // The user may select Sending access even when we requested full_access.
    result = grant.scope?.split(/\s+/).includes("full_access")
      ? await setupResend(
          ctx.settings,
          grant.access_token,
          ctx.domain,
          endpoint,
          pending.baseVersion,
        )
      : "permission";
  } catch {
    // No provider error bodies or token material in logs, URLs, or the response.
  } finally {
    revoked = await revoke(pending, refresh.data.refresh_token);
  }
  return redirect(ctx.url, result, revoked);
}

function redirect(url: URL, result: ResendResult, revoked = true) {
  const params = new URLSearchParams({ section: "outbound", resend: result });
  if (!revoked) params.set("revoke", "failed");
  return withHeaders(new Response(null, { status: 303 }), {
    Location: `/dashboard/settings?${params}`,
    "Set-Cookie": cookie(url, ""),
  });
}

async function callback(request: Request, ctx: Context) {
  const { url } = ctx;
  const state = url.searchParams.get("state");
  const value = readCookie(request, cookieName(url));
  if (!state || !value || !/^[\w-]{43}$/.test(state)) return redirect(url, "expired");
  const raw = await ctx.settings.openSession(value, binding(ctx, state));
  if (!raw) return redirect(url, "expired");
  const pending = session.parse(JSON.parse(raw));
  if (pending.expires <= ctx.now.getTime()) return redirect(url, "expired");
  const error = url.searchParams.get("error");
  if (error === "access_denied") return redirect(url, "cancelled");
  if (error === "invalid_scope") return redirect(url, "permission");
  if (error) return redirect(url, "failed");
  const code = url.searchParams.get("code");
  if (!code || code.length > 2048) return redirect(url, "expired");
  try {
    return await finish(ctx, pending, code);
  } catch {
    return redirect(url, "failed");
  }
}

export async function handleResendOAuth(
  request: Request,
  settings: OutboundSettings,
  sender: string,
  identity: AccessIdentity,
  now: Date,
) {
  const url = new URL(request.url);
  const domain = domainOf(sender);
  if (!domain || (url.protocol !== "https:" && !isLoopback(url.hostname)))
    return json({ error: "origin" }, 400);
  const ctx = { url, settings, domain, identity, now };
  if (url.pathname === CALLBACK && request.method === "GET") return callback(request, ctx);
  if (url.pathname === "/dashboard/api/outbound/resend/start" && request.method === "POST")
    return start(request, ctx);
  throw new BadRequest("Method not allowed", 405);
}
