import type { MailAddress } from "@server/domain/types";
import { z } from "zod";

const email = z.email();
const separator = /[,;，；]/;

export function formatAddressList(list: MailAddress[] = []): string {
  return list
    .map(({ name, address }) => {
      if (!name) return address;
      const display = /[,;，；@"\\<>]/.test(name) ? `"${name.replace(/["\\]/g, "\\$&")}"` : name;
      return `${display} <${address}>`;
    })
    .join(", ");
}

// Quoted display names from address books can contain list separators.
export function parseAddressList(raw: string) {
  const valid: MailAddress[] = [];
  let invalid = false;
  let quoted = false;
  let start = 0;
  for (let i = 0; i <= raw.length; i++) {
    const ch = raw[i];
    if (quoted && ch === "\\") {
      i++;
      continue;
    }
    if (ch === '"') quoted = !quoted;
    if (ch && (quoted || !separator.test(ch))) continue;
    const part = raw.slice(start, i).trim();
    start = i + 1;
    if (!part) continue;
    const bracket = /^(?:"((?:[^"\\]|\\.)*)"|([^"<>@]*))\s*<([^<>]+)>$/.exec(part);
    const name = (bracket?.[1]?.replace(/\\(.)/g, "$1") ?? bracket?.[2] ?? "").trim();
    const address = (bracket?.[3] ?? part).trim().toLowerCase();
    if (name.length > 120 || !email.safeParse(address).success) {
      invalid = true;
      continue;
    }
    valid.push(name ? { address, name } : { address });
  }
  const tooMany = valid.length > 50;
  return {
    valid,
    tooMany,
    invalid: invalid || quoted || tooMany || Boolean(raw.trim() && !valid.length),
  };
}

export function replyAddressHint(
  source: { fromAddress: string; replyTo?: string | null } | null,
  recipients: Record<"to" | "cc" | "bcc", string>,
) {
  const target = source?.replyTo?.toLowerCase();
  if (!source || !target || target === source.fromAddress.toLowerCase()) return null;
  const fields = (["to", "cc", "bcc"] as const).filter((field) =>
    parseAddressList(recipients[field]).valid.some(({ address }) => address === target),
  );
  return fields.length ? { sender: source.fromAddress, target, fields } : null;
}
