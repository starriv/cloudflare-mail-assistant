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
          ? `信任发件人（${signals.senderRule?.label}），未隔离`
          : `信任发件人：${signals.senderRule?.label}`,
    };
  }
  if (signals.senderRule?.action === "digest") {
    return { action: "digest", source: "rule", reason: `发件人规则：${signals.senderRule.label}` };
  }

  if (policy.action === "quarantine") {
    return c.confidence >= rules.quarantineMinConfidence
      ? {
          action: "quarantine",
          source: "ai",
          reason: `AI 判为${CATEGORY_NAME[c.category] ?? c.category}`,
        }
      : { action: "digest", source: "ai", reason: "把握不足，转入日报" };
  }

  if (rules.forwardVerification && (c.category === "verification" || detectedOtp)) {
    return { action: "forward", source: "ai", reason: "含验证码" };
  }
  if (rules.forwardHighImportance && c.importance === "high") {
    return { action: "forward", source: "ai", reason: "重要度高" };
  }
  if (policy.action === "forward") {
    return { action: "forward", source: "ai", reason: "分类设为即时推送" };
  }
  return { action: "digest", source: "ai", reason: "分类设为收进日报" };
}

export function fallbackDecision(reason: string): Decision {
  return { action: "forward", source: "fallback", reason };
}
