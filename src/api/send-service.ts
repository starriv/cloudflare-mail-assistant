import type { DraftRecord, MailAddress, MessageRecord } from "../domain/types";
import { domainOf } from "../lib/address";
import { toBase64 } from "../lib/base64";
import type { Logger } from "../lib/logger";
import { makeSnippet } from "../mail/thread";
import {
  type Mailer,
  MailRejected,
  type MessageStore,
  type OutgoingAttachment,
  type OutgoingMail,
  type RawArchive,
} from "../ports";
import type { AttachmentsRepository } from "./attachments-repo";
import type { DraftsRepository } from "./drafts-repo";
import { ApiError } from "./http";
import type { MailboxRepository } from "./mailbox-repo";

export interface OutboundRawStorage {
  get(key: string): Promise<ReadableStream | null>;
  delete?(keys: string[]): Promise<void>;
}

export interface SendServiceDeps {
  mailer: Mailer;
  store: MessageStore;
  mailbox: MailboxRepository;
  drafts: DraftsRepository;
  attachments: AttachmentsRepository;
  archive: RawArchive;
  rawStorage: OutboundRawStorage;
  sender: { address: string; name: string };
  maxAttachBytes: number;
  logger: Logger;
  now: () => Date;
  newId: () => string;
}

export interface SendMailInput {
  idempotencyKey?: string;
  attempt?: { expiresAt: string; retryBinding?: string };
  from?: MailAddress;
  to: MailAddress[];
  cc?: MailAddress[];
  bcc?: MailAddress[];
  subject: string;
  textBody: string;
  htmlBody?: string | null;
  replyToMessageId?: string | null;
  attachmentIds?: string[];
  draft?: DraftRecord;
}

export class DeliveryUnknown extends ApiError {
  constructor(
    readonly retryBinding: string | null,
    status = 502,
  ) {
    super(
      status,
      status === 409 ? "CONFLICT" : "MAIL_SEND_FAILED",
      "投递结果待确认，请先在原发信服务核查，勿切换服务或更换幂等键重发",
      { reason: "DELIVERY_UNKNOWN" },
    );
  }
}

async function deliver(
  mail: OutgoingMail,
  deps: SendServiceDeps,
  attempt?: SendMailInput["attempt"],
) {
  const { mailer } = deps;
  const retryBinding = attempt?.retryBinding;
  if (retryBinding && (await mailer.retryBinding?.(mail)) !== retryBinding)
    throw new DeliveryUnknown(retryBinding, 409);
  // 附件读取和请求指纹计算都可能耗时。投递前为上游的 15 秒超时留出余量。
  if (attempt && !(Date.parse(attempt.expiresAt) > deps.now().getTime() + 30_000))
    throw new DeliveryUnknown(retryBinding ?? null, 409);
  try {
    return await mailer.send(mail);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    deps.logger.error("outbound_mail_send_failed", {
      error: msg,
      toCount: Array.isArray(mail.to) ? mail.to.length : 1,
    });
    if (msg.includes("E_RECIPIENT_PLAN_RESTRICTED") || msg.includes("not verified")) {
      throw new ApiError(
        402,
        "PLAN_RESTRICTED",
        "当前 Cloudflare 账户未开通 Workers Paid 外部发件权限，仅允许发送到已验证地址",
        { rawError: msg },
      );
    }
    if (err instanceof MailRejected)
      throw new ApiError(502, "MAIL_SEND_FAILED", `邮件发送失败：${msg}`);
    // 不支持幂等或无法生成绑定时，仍需保留记录，禁止重发。
    if (retryBinding) throw new DeliveryUnknown(retryBinding);
    const binding =
      mail.idempotencyKey && mailer.retryBinding
        ? await mailer.retryBinding(mail).catch(() => null)
        : null;
    throw new DeliveryUnknown(binding);
  }
}

export async function sendOutboundMail(
  input: SendMailInput,
  deps: SendServiceDeps,
): Promise<MessageRecord> {
  if (!input.to.length) {
    throw new ApiError(422, "VALIDATION_ERROR", "至少需要一个收件人");
  }
  const senderDomain = domainOf(deps.sender.address);
  if (!senderDomain) {
    throw new ApiError(503, "SERVICE_UNAVAILABLE", "无法发信：请检查 SENDER_ADDRESS");
  }
  const from: MailAddress = input.from
    ? {
        address: input.from.address.toLowerCase(),
        ...(input.from.name ? { name: input.from.name } : {}),
      }
    : { address: deps.sender.address, name: deps.sender.name };

  if (domainOf(from.address) !== senderDomain) {
    throw new ApiError(403, "FORBIDDEN", `发件地址必须属于已配置域名 @${senderDomain}`);
  }

  const now = deps.now();
  const id = deps.newId();

  let threadId = id;
  let parentId: string | undefined;
  let inReplyTo: string | null = null;
  let references: string[] = [];

  if (input.replyToMessageId) {
    const parent = await deps.mailbox.get(input.replyToMessageId);
    if (parent) {
      parentId = parent.id;
      threadId = parent.threadId || parent.id;
      if (parent.messageId) {
        const parentMsgId = ensureAngleMsgId(parent.messageId);
        if (parentMsgId) {
          inReplyTo = parentMsgId;
          const parentRefs = (parent.references ?? []).map(ensureAngleMsgId).filter(Boolean);
          references = [...new Set([...parentRefs, parentMsgId])].slice(-50);
        }
      }
    }
  }

  const requestedIds = [...new Set(input.attachmentIds ?? [])];
  const storedAttachments = await deps.attachments.getMany(requestedIds);
  if (storedAttachments.length !== requestedIds.length) {
    throw new ApiError(404, "NOT_FOUND", "部分附件不存在或已过期，请重新上传");
  }

  const totalAttachSize = storedAttachments.reduce((acc, a) => acc + a.size, 0);
  if (totalAttachSize > deps.maxAttachBytes) {
    throw new ApiError(413, "PAYLOAD_TOO_LARGE", "所有附件总大小超过单封邮件上限");
  }

  const attachments: OutgoingAttachment[] = [];
  for (const att of storedAttachments) {
    const stream = await deps.rawStorage.get(att.r2Key);
    if (!stream) {
      throw new ApiError(404, "NOT_FOUND", `附件 ${att.filename} 内容已过期，请重新上传`);
    }
    const content = new Uint8Array(await new Response(stream).arrayBuffer());
    attachments.push({
      filename: att.filename,
      contentType: att.mimeType,
      content,
    });
  }

  // 两种发信通道都使用原信的 Message-ID 关联回复。
  const threadingHeaders: Record<string, string> = {
    ...(inReplyTo ? { "In-Reply-To": inReplyTo } : {}),
    ...(references.length ? { References: references.join(" ") } : {}),
  };
  const hasThreadingHeaders = Object.keys(threadingHeaders).length > 0;

  const { messageId: assignedMessageId, resendEmailId } = await deliver(
    {
      idempotencyKey: input.idempotencyKey,
      from,
      to: input.to,
      ...(input.cc?.length ? { cc: input.cc } : {}),
      ...(input.bcc?.length ? { bcc: input.bcc } : {}),
      subject: cleanHeader(input.subject),
      text: input.textBody || (input.htmlBody ? "" : " "),
      ...(input.htmlBody ? { html: input.htmlBody } : {}),
      ...(hasThreadingHeaders ? { headers: threadingHeaders } : {}),
      ...(attachments.length ? { attachments } : {}),
    },
    deps,
    input.attempt,
  );

  const messageId = ensureAngleMsgId(assignedMessageId) || `<${id}@${senderDomain}>`;

  // Archive outbound message in R2 as RFC 5322 MIME (including attachments)
  const rawKey = `${now.toISOString().slice(0, 10).replace(/-/g, "/")}/sent-${id}.eml`;
  let archivedKey: string | null = null;
  try {
    const rawEml = buildMimeEml({
      from,
      to: input.to,
      ...(input.cc?.length ? { cc: input.cc } : {}),
      subject: input.subject,
      messageId,
      ...(inReplyTo ? { inReplyTo } : {}),
      ...(references.length ? { references } : {}),
      date: now,
      textBody: input.textBody,
      ...(input.htmlBody ? { htmlBody: input.htmlBody } : {}),
      attachments,
    });
    await deps.archive.put(rawKey, rawEml, {
      direction: "outbound",
      from: from.address,
    });
    archivedKey = rawKey;
  } catch (err) {
    deps.logger.warn("outbound_archive_failed", { error: String(err) });
  }

  const iso = now.toISOString();
  const record: MessageRecord = {
    id,
    receivedAt: iso,
    messageId,
    fromAddress: from.address,
    fromName: from.name ?? null,
    toAddress: input.to.map((a) => a.address).join(", "),
    subject: cleanHeader(input.subject),
    category: null,
    importance: null,
    confidence: null,
    summary: null,
    keyInfo: {},
    action: "sent",
    decisionSource: "user",
    decisionReason: "用户发送",
    auth: { spf: "pass", dkim: "pass", dmarc: "pass", authservId: null },
    classifierTrace: null,
    rawKey: archivedKey,
    senderRuleId: null,
    direction: "outbound",
    threadId,
    inReplyTo,
    references,
    cc: input.cc ?? [],
    bcc: input.bcc ?? [],
    replyTo: null,
    snippet: makeSnippet(input.textBody),
    hasAttachments: attachments.length > 0,
    isRead: true,
    isStarred: false,
    archivedAt: null,
    snoozedUntil: null,
    updatedAt: iso,
    deletedAt: null,
  };

  // 邮件已被投递：之后的落库与清理一律尽力而为，绝不能再抛错，
  // 否则调用方会释放幂等键，客户端用同一个 Idempotency-Key 重试会造成重复发信。
  try {
    const saved = await deps.store.save(record, resendEmailId, parentId);
    Object.assign(record, saved);
  } catch (err) {
    deps.logger.error("outbound_record_save_failed", { mailId: id, error: String(err) });
  }
  const draft = input.draft;
  if (draft) {
    await deps.drafts.deleteIfUnchanged(draft).catch((err: unknown) => {
      deps.logger.error("outbound_draft_delete_failed", {
        mailId: id,
        draftId: draft.id,
        error: String(err),
      });
    });
  }
  if (requestedIds.length) {
    const r2Keys = await deps.attachments.deleteMany(requestedIds).catch(() => [] as string[]);
    if (r2Keys.length && deps.rawStorage.delete) {
      await deps.rawStorage.delete(r2Keys).catch(() => undefined);
    }
  }

  deps.logger.info("outbound_mail_sent", {
    mailId: id,
    threadId: record.threadId,
    toCount: input.to.length,
  });
  return record;
}

function cleanHeader(v: string): string {
  return v.replace(/[\r\n]+/g, " ").trim();
}

function ensureAngleMsgId(raw: string | null | undefined): string {
  if (!raw) return "";
  const inner = cleanHeader(raw)
    .replace(/^<+|>+$/g, "")
    .trim();
  return inner ? `<${inner}>` : "";
}

function encodeMimeWordIfNeeded(value: string): string {
  const clean = cleanHeader(value);
  if (!clean) return "";
  // Pure printable ASCII without special characters
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  const b64 = toBase64(new TextEncoder().encode(clean));
  return `=?UTF-8?B?${b64}?=`;
}

function formatAddr(a: MailAddress): string {
  const addr = cleanHeader(a.address);
  if (!a.name) return addr;
  const name = cleanHeader(a.name);
  if (!name) return addr;
  if (!/^[\x20-\x7E]*$/.test(name)) {
    return `${encodeMimeWordIfNeeded(name)} <${addr}>`;
  }
  if (/[,;<>"()[\]\\@:]/.test(name)) {
    return `"${name.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}" <${addr}>`;
  }
  return `${name} <${addr}>`;
}

function wrapBase64(bytes: Uint8Array): string {
  const b64 = toBase64(bytes);
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += 76) {
    lines.push(b64.slice(i, i + 76));
  }
  return lines.join("\r\n");
}

function buildMimeEml(args: {
  from: MailAddress;
  to: MailAddress[];
  cc?: MailAddress[];
  subject: string;
  messageId: string;
  inReplyTo?: string;
  references?: string[];
  date: Date;
  textBody: string;
  htmlBody?: string;
  attachments: OutgoingAttachment[];
}): Uint8Array {
  const headers = [
    `From: ${formatAddr(args.from)}`,
    `To: ${args.to.map(formatAddr).join(", ")}`,
    ...(args.cc?.length ? [`Cc: ${args.cc.map(formatAddr).join(", ")}`] : []),
    `Subject: ${encodeMimeWordIfNeeded(args.subject)}`,
    `Message-ID: ${cleanHeader(args.messageId)}`,
    ...(args.inReplyTo ? [`In-Reply-To: ${cleanHeader(args.inReplyTo)}`] : []),
    ...(args.references?.length ? [`References: ${cleanHeader(args.references.join(" "))}`] : []),
    `Date: ${args.date.toUTCString()}`,
    "MIME-Version: 1.0",
  ];

  const textPart = [
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrapBase64(new TextEncoder().encode(args.textBody)),
  ].join("\r\n");

  let bodySection: string;
  if (args.htmlBody) {
    const altBoundary = `----=_Alt_${crypto.randomUUID().replace(/-/g, "")}`;
    const htmlPart = [
      "Content-Type: text/html; charset=utf-8",
      "Content-Transfer-Encoding: base64",
      "",
      wrapBase64(new TextEncoder().encode(args.htmlBody)),
    ].join("\r\n");
    bodySection = [
      `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
      "",
      `--${altBoundary}`,
      textPart,
      `--${altBoundary}`,
      htmlPart,
      `--${altBoundary}--`,
    ].join("\r\n");
  } else {
    bodySection = textPart;
  }

  if (!args.attachments.length) {
    return new TextEncoder().encode([...headers, bodySection].join("\r\n"));
  }

  const mixedBoundary = `----=_Mixed_${crypto.randomUUID().replace(/-/g, "")}`;
  const parts: string[] = [`--${mixedBoundary}`, bodySection];
  for (const att of args.attachments) {
    const safeFilename = cleanHeader(att.filename).replace(/"/g, "'");
    parts.push(
      `--${mixedBoundary}`,
      `Content-Type: ${cleanHeader(att.contentType) || "application/octet-stream"}; name="${encodeMimeWordIfNeeded(safeFilename)}"`,
      `Content-Disposition: attachment; filename="${encodeMimeWordIfNeeded(safeFilename)}"`,
      "Content-Transfer-Encoding: base64",
      "",
      wrapBase64(att.content),
    );
  }
  parts.push(`--${mixedBoundary}--`);

  return new TextEncoder().encode(
    [...headers, `Content-Type: multipart/mixed; boundary="${mixedBoundary}"`, "", ...parts].join(
      "\r\n",
    ),
  );
}
