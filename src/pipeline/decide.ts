import type { Classification, Decision, Signals } from "../domain/types";
import type { Rules } from "../policy/schema";

export function ruleDecision(signals: Signals): Decision | null {
  if (signals.allowlisted) return null;
  if (signals.blocklisted) {
    return {
      action: "quarantine",
      source: "rule",
      reason: `发件人规则：${signals.senderRule?.label ?? "黑名单"}`,
    };
  }
  if (signals.auth.dmarc === "fail") {
    return { action: "quarantine", source: "rule", reason: "DMARC 校验失败" };
  }
  return null;
}

export type DecisionRules = Pick<
  Rules,
  "categories" | "quarantineMinConfidence" | "forwardHighImportance" | "forwardVerification"
>;

const CATEGORY_NAME: Record<string, string> = { spam: "垃圾", phishing: "钓鱼" };

export function aiDecision(
  c: Classification,
  signals: Signals,
  rules: DecisionRules,
  detectedOtp: string | null,
): Decision {
  const policy = rules.categories[c.category];

  if (signals.allowlisted) {
    return {
      action: "forward",
      source: "rule",
      reason:
        policy.action === "quarantine"
          ? `信任发件人（${signals.senderRule?.label}），未拦截`
          : `信任发件人：${signals.senderRule?.label}`,
    };
  }
  if (signals.senderRule?.action === "inbox") {
    return { action: "inbox", source: "rule", reason: `发件人规则：${signals.senderRule.label}` };
  }

  if (policy.action === "quarantine") {
    return c.confidence >= rules.quarantineMinConfidence
      ? {
          action: "quarantine",
          source: "ai",
          reason: `AI 判为${CATEGORY_NAME[c.category] ?? c.category}`,
        }
      : { action: "inbox", source: "ai", reason: "AI 拿不准是否为垃圾邮件，先放入普通收件" };
  }

  if (rules.forwardVerification && (c.category === "verification" || detectedOtp)) {
    return { action: "forward", source: "ai", reason: "含验证码" };
  }
  if (rules.forwardHighImportance && c.importance === "high") {
    return { action: "forward", source: "ai", reason: "重要度高" };
  }
  if (
    c.needsFollowUp &&
    c.category !== "promotion" &&
    c.category !== "newsletter" &&
    c.category !== "verification"
  ) {
    return { action: "forward", source: "ai", reason: "AI 判断需要本人跟进，动态放入重点" };
  }
  if (policy.action === "forward") {
    return { action: "forward", source: "ai", reason: "这类邮件设为重点邮件" };
  }
  return { action: "inbox", source: "ai", reason: "归入普通收件" };
}

export function fallbackDecision(reason: string): Decision {
  return { action: "forward", source: "fallback", reason };
}
