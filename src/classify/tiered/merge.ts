import type { Classification, KeyInfo } from "../../domain/types";

export function mergeClassifications(
  extracted: Classification,
  reviewed: Classification,
): Classification {
  const keyInfo: KeyInfo = { ...extracted.keyInfo };
  if (!keyInfo.verificationCode && reviewed.keyInfo.verificationCode) {
    keyInfo.verificationCode = reviewed.keyInfo.verificationCode;
  }
  return {
    category: reviewed.category,
    importance: reviewed.importance,
    confidence: reviewed.confidence,
    summary: reviewed.summary,
    keyPoints: reviewed.keyPoints.length ? reviewed.keyPoints : extracted.keyPoints,
    keyInfo,
    reason: reviewed.reason,
    needsFollowUp:
      reviewed.category === "verification"
        ? false
        : Boolean(reviewed.needsFollowUp ?? extracted.needsFollowUp),
  };
}
