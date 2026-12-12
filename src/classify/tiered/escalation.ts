import { CATEGORIES, type Category, type Classification } from "../../domain/types";
import type { Rules } from "../../policy/schema";

export interface EscalationPolicy {
  minConfidence: number;
  reviewCategories: readonly Category[];
  reviewHighImportance: boolean;
}

export const DEFAULT_REVIEW_CATEGORIES: readonly Category[] = [
  "spam",
  "phishing",
  "action_required",
  "personal",
];

export function defaultEscalationPolicy(minConfidence: number): EscalationPolicy {
  return {
    minConfidence,
    reviewCategories: DEFAULT_REVIEW_CATEGORIES,
    reviewHighImportance: true,
  };
}

export function escalationReason(c: Classification, policy: EscalationPolicy): string | null {
  if (c.confidence < policy.minConfidence) {
    return `类别置信度 ${Math.round(c.confidence * 100)}% 低于 ${Math.round(policy.minConfidence * 100)}%`;
  }
  if (policy.reviewCategories.includes(c.category)) {
    return `类别 ${c.category} 需要复核`;
  }
  if (policy.reviewHighImportance && (c.importance === "high" || c.needsFollowUp)) {
    return c.importance === "high" ? "高重要度需要复核" : "跟进事项需要复核";
  }
  return null;
}

export function escalationPolicyFrom(
  rules: Pick<Rules, "categories" | "escalationConfidence" | "reviewHighImportance">,
): EscalationPolicy {
  return {
    minConfidence: rules.escalationConfidence,
    reviewCategories: CATEGORIES.filter((c) => rules.categories[c].review),
    reviewHighImportance: rules.reviewHighImportance,
  };
}
