import { sha256Base64Url } from "../api/request-signing";
import type { MailAddress } from "../domain/types";
import { toBase64 } from "../lib/base64";
import { singleLine } from "../lib/text";
import { type Mailer, MailRejected, type MailSendResult, type OutgoingMail } from "../ports";

function mailbox({ name, address }: MailAddress): string {
  const display = singleLine(name ?? "");
  if (!display) return address;
  const quoted = display.replace(/["\\]/g, "\\$&");
  return `"${quoted}" <${address}>`;
}

function payload(mail: OutgoingMail) {
  return {
    from: mailbox(mail.from),
    to: (Array.isArray(mail.to) ? mail.to : [mail.to]).map(mailbox),
    cc: mail.cc?.map(mailbox),
    bcc: mail.bcc?.map(mailbox),
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    reply_to: mail.replyTo && mailbox(mail.replyTo),
    headers: mail.headers,
    attachments: mail.attachments?.map((a) => ({
      filename: a.filename,
      content_type: a.contentType,
      content: toBase64(a.content),
    })),
  };
}

// 上游错误可能包含收件人、邮件内容等，不能直接写到日志或返回客户端。
function sendError(status: number): Error {
  if (status === 401 || status === 403) {
    return new MailRejected(`Resend 拒绝发信（${status}），请检查 API Key 权限和发件域名验证`);
  }
  if (status === 429) return new MailRejected("Resend 已达发送频率或额度限制（429）");
  if ([400, 404, 405, 413, 415, 422].includes(status))
    return new MailRejected(`Resend 拒绝发信（HTTP ${status}）`);
  return new Error(`Resend 发信失败（HTTP ${status}）`);
}

export class ResendMailer implements Mailer {
  constructor(private readonly apiKey: string) {}

  async retryBinding(mail: OutgoingMail) {
    // 发信权限的 Key 不能查询团队 ID。凭据轮换后无法证明账号相同，保守阻止重发。
    return `resend:${await sha256Base64Url(JSON.stringify([this.apiKey, payload(mail)]))}`;
  }

  async send(mail: OutgoingMail): Promise<MailSendResult> {
    const body = JSON.stringify(payload(mail));
    let res: Response;
    try {
      res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        // Workers 只支持 follow / manual，禁止将密钥和邮件转发到重定向地址。
        redirect: "manual",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
          "User-Agent": "cloudflare-mail-assistant",
          ...(mail.idempotencyKey ? { "Idempotency-Key": mail.idempotencyKey } : {}),
        },
        body,
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new Error("Resend 请求中断或超时，请先确认发送状态");
    }
    if (!res.ok) throw sendError(res.status);

    const data = await res.json<{ id?: unknown }>().catch(() => null);
    if (typeof data?.id !== "string" || !data.id.trim()) {
      throw new Error("Resend 响应异常，请先确认发送状态");
    }
    // 资源 ID 仅用于关联签名回调，不能用作邮件头 Message-ID。
    return { resendEmailId: data.id };
  }
}
