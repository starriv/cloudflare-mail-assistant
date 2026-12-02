import PostalMime, { type Address as PmAddress } from "postal-mime";
import { cleanVerificationCode } from "../classify/sanitize";
import type { MailAddress, MailHeader, ParsedAttachment, ParsedMail } from "../domain/types";
import { htmlToText, singleLine } from "../lib/text";
import { isExtractableDocument } from "./attachments";

export async function parseMail(raw: Uint8Array): Promise<ParsedMail> {
  const email = await PostalMime.parse(raw, { attachmentEncoding: "arraybuffer" });

  const plain = email.text?.trim() ?? "";
  let text = plain ? (email.text as string) : "";
  if (email.html && plain.length < 40) {
    const fromHtml = htmlToText(email.html);
    if (!plain || fromHtml.length > plain.length * 2) text = fromHtml;
  }

  const rawInReplyTo = email.inReplyTo?.trim() || null;
  const rawReferences = parseReferences(email.references);

  return {
    messageId: email.messageId ?? null,
    inReplyTo: rawInReplyTo,
    references: rawReferences,
    from: toMailbox(email.from),
    replyTo: (email.replyTo ?? []).flatMap(flattenAddress)[0] ?? null,
    returnPath: email.returnPath ? singleLine(email.returnPath).toLowerCase() : null,
    to: (email.to ?? []).flatMap(flattenAddress),
    cc: (email.cc ?? []).flatMap(flattenAddress),
    subject: singleLine(email.subject ?? ""),
    date: email.date ?? null,
    text,
    html: email.html ?? null,
    otp: cleanVerificationCode(email.otp?.code) ?? null,
    headers: email.headers.map((h): MailHeader => ({ key: h.key.toLowerCase(), value: h.value })),
    attachments: email.attachments.map((a): ParsedAttachment => {
      const filename = singleLine(a.filename ?? "(未命名)");
      const size = byteLength(a.content);
      return {
        filename,
        mimeType: a.mimeType,
        size,
        ...(isExtractableDocument(filename, a.mimeType, size)
          ? { content: toBytes(a.content) }
          : {}),
      };
    }),
  };
}

export interface ParsedMailBody {
  text: string;
  html: string | null;
  attachments: {
    id: string;
    filename: string;
    mimeType: string;
    size: number;
    inline: boolean;
    contentId: string | null;
    content: Uint8Array;
  }[];
}

export async function parseMailBody(raw: Uint8Array): Promise<ParsedMailBody> {
  const email = await PostalMime.parse(raw, { attachmentEncoding: "arraybuffer" });
  const plain = email.text?.trim() ?? "";
  let text = plain ? (email.text as string) : "";
  if (email.html && !plain) {
    text = htmlToText(email.html);
  }
  return {
    text,
    html: email.html ?? null,
    attachments: email.attachments.map((a, idx) => ({
      id: `att-${idx}`,
      filename: singleLine(a.filename ?? "(未命名)"),
      mimeType: a.mimeType || "application/octet-stream",
      size: byteLength(a.content),
      inline: a.disposition === "inline",
      contentId: a.contentId ?? null,
      content: toBytes(a.content),
    })),
  };
}

function parseReferences(refs: string | undefined): string[] {
  if (!refs) return [];
  const matches = refs.match(/<[^>]+>/g);
  if (matches?.length) return [...new Set(matches.map((s) => s.trim()))];
  return refs
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function toMailbox(a: PmAddress | undefined): MailAddress | null {
  if (!a) return null;
  const first = flattenAddress(a)[0];
  return first ?? null;
}

function flattenAddress(a: PmAddress): MailAddress[] {
  const boxes = a.group ? a.group : [a];
  return boxes
    .filter((b) => typeof b.address === "string" && b.address.includes("@"))
    .map((b) => {
      const name = singleLine(b.name ?? "");
      const address = (b.address as string).toLowerCase();
      return name ? { address, name } : { address };
    });
}

function byteLength(c: ArrayBuffer | Uint8Array | string): number {
  if (typeof c === "string") return new TextEncoder().encode(c).byteLength;
  return c.byteLength;
}

function toBytes(c: ArrayBuffer | Uint8Array | string): Uint8Array {
  if (c instanceof Uint8Array) return c;
  if (typeof c === "string") return new TextEncoder().encode(c);
  return new Uint8Array(c);
}

export function getHeader(mail: Pick<ParsedMail, "headers">, key: string): string | null {
  const k = key.toLowerCase();
  return mail.headers.find((h) => h.key === k)?.value ?? null;
}

export function getHeaders(mail: Pick<ParsedMail, "headers">, key: string): string[] {
  const k = key.toLowerCase();
  return mail.headers.filter((h) => h.key === k).map((h) => h.value);
}
