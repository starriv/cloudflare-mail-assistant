import { singleLine } from "../lib/text";

export function normalizeMessageId(id: string | null | undefined): string | null {
  if (!id) return null;
  const trimmed = id
    .trim()
    .replace(/^<+|>+$/g, "")
    .trim()
    .toLowerCase();
  return trimmed || null;
}

export function computeThreadId(input: {
  id: string;
  messageId?: string | null;
  inReplyTo?: string | null;
  references?: readonly string[];
}): string {
  const rootRef = input.references?.length ? normalizeMessageId(input.references[0]) : null;
  if (rootRef) return rootRef;
  const reply = normalizeMessageId(input.inReplyTo);
  if (reply) return reply;
  const own = normalizeMessageId(input.messageId);
  if (own) return own;
  return input.id;
}

export function makeSnippet(text: string | null | undefined, maxLen = 200): string | null {
  if (!text) return null;
  const clean = singleLine(text).trim();
  if (!clean) return null;
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}
