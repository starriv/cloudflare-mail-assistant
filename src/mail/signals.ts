import type { Config } from "../config";
import type { MatchedRule, ParsedMail, Signals } from "../domain/types";
import { domainOf } from "../lib/address";
import { describeRule, firstMatch } from "../policy/match";
import type { SenderRule } from "../policy/schema";
import { parseAuthResults } from "./auth";
import { getHeader } from "./parse";

type SignalConfig = Pick<Config, "trustedAuthservSuffix">;

export function computeSignals(
  mail: ParsedMail,
  envelopeFrom: string,
  config: SignalConfig,
  senderRules: readonly SenderRule[] = [],
): Signals {
  const auth = parseAuthResults(mail.headers, config.trustedAuthservSuffix);
  const senderAddress = (mail.from?.address ?? envelopeFrom).toLowerCase();
  const senderDomain = domainOf(senderAddress);

  const rule = firstMatch(senderRules, {
    address: senderAddress,
    envelopeFrom: envelopeFrom.toLowerCase(),
    subject: mail.subject,
  });
  const senderRule: MatchedRule | null = rule
    ? { id: rule.id, action: rule.action, label: describeRule(rule) }
    : null;

  const onAllowlist = rule?.action === "trust";
  const allowlisted = onAllowlist && auth.dmarc === "pass";

  const precedence = getHeader(mail, "precedence")?.toLowerCase() ?? "";
  const bulk =
    getHeader(mail, "list-unsubscribe") !== null ||
    getHeader(mail, "list-id") !== null ||
    precedence === "bulk" ||
    precedence === "list";

  return {
    auth,
    senderAddress,
    senderDomain,
    allowlisted,
    allowlistSpoofSuspected: onAllowlist && !allowlisted,
    blocklisted: rule?.action === "quarantine",
    senderRule,
    bulk,
  };
}
