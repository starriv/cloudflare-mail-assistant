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

  return {
    messageId: email.messageId ?? null,
    from: toMailbox(email.from),
    replyTo: (email.replyTo ?? []).flatMap(flattenAddress)[0] ?? null,
    returnPath: email.returnPath ? singleLine(email.returnPath).toLowerCase() : null,
    to: (email.to ?? []).flatMap(flattenAddress),
    subject: singleLine(email.subject ?? ""),
    date: email.date ?? null,
    text,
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
