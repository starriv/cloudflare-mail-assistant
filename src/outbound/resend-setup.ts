import { z } from "zod";
import { readUtf8Bounded } from "../dashboard/http";
import { OutboundUpdate, type ResendResult, WebhookSecret } from "./schema";
import type { OutboundSettings } from "./settings";

export const RESEND_API = "https://api.resend.com";

export class SetupError extends Error {
  constructor(readonly result: ResendResult) {
    super(result);
  }
}

// Never forward an OAuth credential to another host or surface provider responses to the UI.
export async function resendRequest(path: string, init: RequestInit) {
  const response = await fetch(RESEND_API + path, {
    ...init,
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  });
  const body = await readUtf8Bounded(response, 256 * 1024);
  if (init.method === "DELETE" && response.status === 202)
    throw new Error("Resend deletion not confirmed");
  if (!response.ok) {
    if (path === "/webhooks" && response.status === 403 && /endpoint limit/i.test(body))
      throw new SetupError("limit");
    // 超时和 5xx 无法证明 POST 没有生效。
    if (response.status >= 400 && response.status < 500 && response.status !== 408)
      throw new SetupError("failed");
    throw new Error("Resend request outcome unknown");
  }
  return body ? (JSON.parse(body) as unknown) : null;
}

const id = z.uuid();
const domainPage = z.object({
  data: z.array(
    z.object({
      id,
      name: z.string(),
      status: z.string(),
      capabilities: z.object({ sending: z.string().optional() }).optional(),
    }),
  ),
  has_more: z.boolean().optional(),
});
const hookList = z.object({ data: z.array(z.object({ id, endpoint: z.string() })) });
const hookInfo = z.object({
  id,
  endpoint: z.string(),
  status: z.literal("enabled"),
  events: z.array(z.string()).refine((events) => events.includes("email.sent")),
  signing_secret: WebhookSecret,
});

function api(access: string, active: () => boolean) {
  return async (path: string, method = "GET", data?: object) => {
    if (!active()) throw new SetupError("conflict");
    return resendRequest(path, {
      method,
      headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json" },
      body: data && JSON.stringify(data),
    });
  };
}

type Api = ReturnType<typeof api>;

async function verifiedDomain(call: Api, domain: string) {
  let cursor = "";
  for (let i = 0; i < 10; i++) {
    const page = domainPage.parse(await call(`/domains?limit=100${cursor}`));
    const item = page.data.find((d) => d.name.toLowerCase() === domain);
    if (item?.status === "verified" && item.capabilities?.sending !== "disabled") return item.id;
    const last = page.data.at(-1);
    if (item || !page.has_more || !last) break;
    cursor = `&after=${last.id}`;
  }
  throw new SetupError("domain");
}

interface Created {
  key?: string;
  token?: string;
  hook?: string;
}

// 只有拿到资源 ID 才能确认回滚。响应丢失或缺少 ID 时不按名称猜测和删除资源。
async function createResource(call: Api, path: string, data: object) {
  try {
    const result = await call(path, "POST", data);
    return z.object({ id }).loose().parse(result);
  } catch (error) {
    if (error instanceof SetupError) throw error;
    throw new SetupError("cleanup");
  }
}

async function ensureHook(
  call: Api,
  endpoint: string,
  created: Created,
  settings: OutboundSettings,
) {
  const { data } = hookList.parse(await call("/webhooks?limit=100"));
  const existing = data.find((hook) => hook.endpoint === endpoint);
  if (existing) {
    if (await settings.hookDeletionPending(existing.id)) throw new SetupError("cleanup");
    const info = hookInfo.safeParse(await call(`/webhooks/${existing.id}`));
    if (!info.success || info.data.id !== existing.id || info.data.endpoint !== endpoint)
      throw new SetupError("hook");
    return info.data.signing_secret;
  }
  const result = await createResource(call, "/webhooks", { endpoint, events: ["email.sent"] });
  created.hook = result.id;
  return z.object({ signing_secret: WebhookSecret }).parse(result).signing_secret;
}

async function deleteResource(call: Api, collection: "api-keys" | "webhooks", resourceId: string) {
  const result = await call(`/${collection}/${resourceId}`, "DELETE");
  z.object({ id: z.literal(resourceId), deleted: z.literal(true) }).parse(result);
}

// Only undo resources returned by our POSTs, while holding the setup lock.
async function rollback(call: Api, created: Created, settings: OutboundSettings, secret?: string) {
  let clean = true;
  if (!created.key && !created.hook) return true;
  const current = await settings.read().catch(() => null);
  // If the D1 write timed out, check whether it actually committed before deleting its key.
  if (created.key && (!current || current.status.keySource === "unreadable")) return false;
  if (created.key && current?.apiKey !== created.token) {
    try {
      await deleteResource(call, "api-keys", created.key);
    } catch {
      clean = false;
    }
  }
  if (created.hook && (!current || current.status.webhookSource === "unreadable")) return false;
  if (created.hook && (!secret || current?.webhookSecret !== secret)) {
    try {
      const confirm = await settings.beginHookDeletion(created.hook);
      await deleteResource(call, "webhooks", created.hook);
      await confirm();
    } catch {
      clean = false;
    }
  }
  return clean;
}

export async function setupResend(
  settings: OutboundSettings,
  access: string,
  domain: string,
  endpoint: string | null,
  baseVersion: number,
): Promise<ResendResult> {
  const lock = await settings.lockSetup();
  if (!lock) return "conflict";
  const call = api(access, lock.active);
  const created: Created = {};
  let release = true;
  let webhookSecret: string | undefined;
  try {
    if ((await settings.read()).status.version !== baseVersion) return "conflict";
    const domainId = await verifiedDomain(call, domain);
    if (endpoint) webhookSecret = await ensureHook(call, endpoint, created, settings);
    const key = await createResource(call, "/api-keys", {
      name: `Cloudflare Mail ${domain.slice(0, 24)} ${crypto.randomUUID().slice(0, 8)}`,
      permission: "sending_access",
      domain_id: domainId,
    });
    created.key = key.id;
    created.token = z.object({ token: z.string() }).parse(key).token;
    if (!lock.active()) throw new SetupError("conflict");
    const result = await settings.save(
      OutboundUpdate.parse({
        baseVersion,
        provider: "resend",
        apiKey: created.token,
        webhookSecret,
      }),
    );
    if (result !== "saved") throw new SetupError(result === "conflict" ? "conflict" : "failed");
    return endpoint ? "connected" : "local";
  } catch (error) {
    if (!(await rollback(call, created, settings, webhookSecret))) {
      // 远端可能仍在处理 DELETE。保留配置锁到期，同时隔离待确认的端点 ID。
      release = !created.hook;
      return "cleanup";
    }
    return error instanceof SetupError ? error.result : "failed";
  } finally {
    if (release) await lock.release().catch(() => console.error("resend_setup_unlock_failed"));
  }
}
