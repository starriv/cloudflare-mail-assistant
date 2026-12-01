export function truncate(s: string, max: number): string {
  if (max <= 0) return "";
  const chars = Array.from(s);
  if (chars.length <= max) return s;
  return `${chars.slice(0, max - 1).join("")}…`;
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: strip ASCII control characters
const CONTROL_CHARS = /[\u0000-\u001f\u007f]+/g;

export function singleLine(s: string): string {
  return s.replace(CONTROL_CHARS, " ").replace(/\s+/g, " ").trim();
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  "#39": "'",
};

const MAX_HTML_INPUT_CHARS = 200_000;

export function htmlToText(html: string): string {
  const capped = html.length > MAX_HTML_INPUT_CHARS ? html.slice(0, MAX_HTML_INPUT_CHARS) : html;
  return capped
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|table|section)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#x?[0-9a-f]+|[a-z]+|#39);/gi, (m, name: string) => {
      const lower = name.toLowerCase();
      if (lower in ENTITIES) return ENTITIES[lower] ?? m;
      if (lower.startsWith("#x")) return safeCodePoint(Number.parseInt(lower.slice(2), 16), m);
      if (lower.startsWith("#")) return safeCodePoint(Number.parseInt(lower.slice(1), 10), m);
      return m;
    })
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function safeCodePoint(cp: number, fallback: string): string {
  try {
    return Number.isFinite(cp) ? String.fromCodePoint(cp) : fallback;
  } catch {
    return fallback;
  }
}

export function normalizeBody(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const unquoted = lines.filter((line) => !line.startsWith(">"));
  const chosen = unquoted.some((line) => line.trim())
    ? unquoted
    : lines.map((line) => line.replace(/^>+\s?/, ""));
  return chosen
    .join("\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function normalizeMarkdown(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
