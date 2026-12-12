import { CATEGORIES, IMPORTANCE } from "../../domain/types";
import { renderClairicFieldInstructions } from "../../prompts";
import {
  type AiInstructions,
  categoryDescriptions,
  DEFAULT_INSTRUCTIONS,
  plainText,
} from "../instructions";
import { VERIFICATION_CODE_PATTERN } from "../sanitize";

export const FIELD = {
  category: "category",
  importance: "importance",
  needsFollowUp: "needs_follow_up",
  summary: "summary",
  amount: "amount",
  deadline: "deadline",
  verificationCode: "verification_code",
  trackingNumber: "tracking_number",
} as const;

export function buildClairicFields(instr: AiInstructions = DEFAULT_INSTRUCTIONS) {
  const guidance = plainText(instr.guidance);
  const text = renderClairicFieldInstructions({
    categories: categoryDescriptions(instr),
    hasGuidance: Boolean(guidance),
    guidance,
  });

  return {
    [FIELD.category]: {
      type: "enum",
      enum: [...CATEGORIES],
      nullable: false,
      instructions: text.category,
    },
    [FIELD.importance]: {
      type: "enum",
      enum: [...IMPORTANCE],
      nullable: false,
      instructions: text.importance,
    },
    [FIELD.needsFollowUp]: {
      type: "boolean",
      nullable: false,
      instructions: text.needsFollowUp,
    },
    [FIELD.summary]: {
      type: "text",
      knowledge: true,
      maxLength: 120,
      instructions: text.summary,
    },
    [FIELD.amount]: {
      type: "text",
      maxLength: 40,
      instructions: text.amount,
    },
    [FIELD.deadline]: {
      type: "date",
      source_only: true,
      instructions: text.deadline,
    },
    [FIELD.verificationCode]: {
      type: "text",
      pattern: VERIFICATION_CODE_PATTERN,
      instructions: text.verificationCode,
    },
    [FIELD.trackingNumber]: {
      type: "text",
      maxLength: 40,
      instructions: text.trackingNumber,
    },
  } as const;
}

export const CLAIRIC_FIELDS = buildClairicFields();
