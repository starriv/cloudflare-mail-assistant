import type { AuthResult, AuthStatus, MailHeader } from "../domain/types";

const UNKNOWN: AuthResult = { spf: "unknown", dkim: "unknown", dmarc: "unknown", authservId: null };

// 只取首个匹配可信 authserv-id 后缀的结果，忽略发件人预置的伪造头
export function parseAuthResults(
  headers: readonly MailHeader[],
  trustedSuffix: string,
): AuthResult {
  for (const h of headers) {
    if (h.key !== "authentication-results" && h.key !== "arc-authentication-results") continue;
    const parsed = parseOne(h.value, h.key === "arc-authentication-results");
    if (parsed && isTrusted(parsed.authservId, trustedSuffix)) return parsed;
  }
  return UNKNOWN;
}

function isTrusted(authservId: string, suffix: string): boolean {
  if (!suffix) return false;
  return authservId === suffix || authservId.endsWith(`.${suffix}`);
}

function parseOne(value: string, isArc: boolean): (AuthResult & { authservId: string }) | null {
  const parts = value
    .replace(/\([^)]*\)/g, " ")
    .split(";")
    .map((p) => p.trim())
    .filter(Boolean);
  if (isArc && parts[0]?.startsWith("i=")) parts.shift();
  const head = parts.shift();
  if (!head) return null;
  const authservId = head.split(/\s+/)[0]?.toLowerCase() ?? "";
  if (!authservId || authservId.includes("=")) return null;

  const results: Record<"spf" | "dkim" | "dmarc", AuthStatus[]> = { spf: [], dkim: [], dmarc: [] };
  for (const p of parts) {
    const m = /^(spf|dkim|dmarc)\s*=\s*([a-z]+)/i.exec(p);
    if (!m) continue;
    const method = m[1]?.toLowerCase() as "spf" | "dkim" | "dmarc";
    results[method].push(normalize(m[2] ?? ""));
  }
  return {
    authservId,
    spf: combine(results.spf),
    dkim: combine(results.dkim),
    dmarc: combine(results.dmarc),
  };
}

function normalize(s: string): AuthStatus {
  switch (s.toLowerCase()) {
    case "pass":
      return "pass";
    case "fail":
    case "hardfail":
      return "fail";
    case "softfail":
      return "softfail";
    case "neutral":
      return "neutral";
    case "none":
      return "none";
    case "temperror":
    case "permerror":
      return "error";
    default:
      return "unknown";
  }
}

function combine(list: AuthStatus[]): AuthStatus {
  if (list.length === 0) return "none";
  if (list.includes("pass")) return "pass";
  return list[0] ?? "none";
}
