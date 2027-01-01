import { z } from "zod";
import { BadRequest, readUtf8Bounded } from "../dashboard/http";
import { WebhookSecret } from "./schema";
import type { OutboundSettings } from "./settings";

const sent = z.object({
  email_id: z.uuid(),
  message_id: z
    .string()
    .max(998)
    .regex(/^<[^<>\s@]+@[^<>\s@]+>$/),
});

function bytes(base64: string) {
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

// https://docs.svix.com/receiving/verifying-payloads/how-manual
async function verify(secret: string, signatures: string[], content: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    bytes(secret.slice(6)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const data = new TextEncoder().encode(content);
  for (const signature of signatures) {
    if (await crypto.subtle.verify("HMAC", key, bytes(signature.slice(3)), data)) return true;
  }
  return false;
}

function reply(status: number) {
  return new Response(null, { status, headers: { "Cache-Control": "no-store" } });
}

export async function handleResendWebhook(
  request: Request,
  db: D1Database,
  settings: OutboundSettings,
) {
  if (request.method !== "POST") return reply(405);
  const id = request.headers.get("svix-id");
  const timestamp = request.headers.get("svix-timestamp");
  const signatures = (request.headers.get("svix-signature") ?? "")
    .split(" ")
    .filter((s) => /^v1,[a-zA-Z0-9+/]{43}=$/.test(s));
  if (
    !id ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(id) ||
    !timestamp ||
    !/^\d{10}$/.test(timestamp) ||
    Math.abs(Date.now() / 1000 - Number(timestamp)) > 300 ||
    !signatures.length ||
    signatures.length > 8
  )
    return reply(401);
  try {
    const body = await readUtf8Bounded(request, 64 * 1024, true).catch((err) => {
      if (err instanceof BadRequest) throw err;
      throw new BadRequest("Invalid UTF-8");
    });
    const secret = WebhookSecret.safeParse((await settings.read()).webhookSecret);
    if (!secret.success) return reply(503);
    if (!(await verify(secret.data, signatures, `${id}.${timestamp}.${body}`))) return reply(401);
    const event = JSON.parse(body);
    if (event?.type !== "email.sent") return reply(204);
    const data = sent.safeParse(event.data);
    if (!data.success) return reply(400);
    // 已写入的 Message-ID 永不被重试或重放覆盖。
    await db
      .prepare(
        `INSERT INTO resend_deliveries(email_id, message_id) VALUES (?, ?)
       ON CONFLICT(email_id) DO UPDATE SET message_id = excluded.message_id
       WHERE resend_deliveries.message_id IS NULL`,
      )
      .bind(data.data.email_id, data.data.message_id)
      .run();
    return reply(204);
  } catch (error) {
    if (error instanceof BadRequest) return reply(error.status);
    if (error instanceof SyntaxError) return reply(400);
    // 故障时让 Resend 重试，日志不记录签名、收件人或邮件内容。
    console.error("resend_webhook_unavailable");
    return reply(503);
  }
}
