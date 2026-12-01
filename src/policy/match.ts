import type { SenderRule } from "./schema";

export interface MatchTarget {
  address: string;
  envelopeFrom: string;
  subject: string;
}

function domainMatches(address: string, domain: string): boolean {
  const at = address.lastIndexOf("@");
  const d = at >= 0 ? address.slice(at + 1) : "";
  return d === domain || d.endsWith(`.${domain}`);
}

export function ruleMatches(rule: SenderRule, t: MatchTarget): boolean {
  if (!rule.enabled) return false;
  const v = rule.value.toLowerCase();
  const addresses = rule.action === "quarantine" ? [t.address, t.envelopeFrom] : [t.address];
  switch (rule.match) {
    case "address":
      return addresses.some((a) => a === v);
    case "domain":
      return addresses.some((a) => domainMatches(a, v));
    case "subject":
      return t.subject.toLowerCase().includes(v);
  }
}

export function firstMatch(rules: readonly SenderRule[], t: MatchTarget): SenderRule | null {
  return rules.find((r) => ruleMatches(r, t)) ?? null;
}

const MATCH_LABEL = { address: "发件人是", domain: "发件域名是", subject: "主题包含" } as const;

export function describeRule(r: Pick<SenderRule, "match" | "value">): string {
  return r.match === "subject"
    ? `${MATCH_LABEL.subject}「${r.value}」`
    : `${MATCH_LABEL[r.match]} ${r.value}`;
}
