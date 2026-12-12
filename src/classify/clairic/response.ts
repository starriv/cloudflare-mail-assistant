import { z } from "zod";
import {
  CATEGORIES,
  type Category,
  type Classification,
  IMPORTANCE,
  type Importance,
  type KeyInfo,
} from "../../domain/types";
import { singleLine, truncate } from "../../lib/text";
import type { ClassifyInput } from "../input";
import { ClassificationError } from "../runtime";
import { cleanShort, cleanVerificationCode } from "../sanitize";
import { FIELD } from "./fields";

const AnswerSchema = z
  .object({
    value: z.unknown().optional(),
    valid: z.boolean().optional(),
    confidence: z.number().optional(),
  })
  .loose();
type Answer = z.infer<typeof AnswerSchema>;

const ResponseSchema = z.object({ answers: z.record(z.string(), AnswerSchema) }).loose();

export function extractAnswers(res: unknown): Record<string, Answer> {
  const candidate =
    res && typeof res === "object" && "result" in res && !("answers" in res)
      ? (res as { result: unknown }).result
      : res;
  const parsed = ResponseSchema.safeParse(candidate);
  if (!parsed.success) throw new ClassificationError("Clairic 返回缺少 answers 字段");
  return parsed.data.answers;
}

function answerValue(a: Answer | undefined): unknown {
  if (!a || a.valid === false) return null;
  return a.value ?? null;
}

function clamp01(n: number | undefined): number {
  return typeof n === "number" && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
}

function oneOf<T extends string>(values: readonly T[], v: unknown): T | null {
  return typeof v === "string" && (values as readonly string[]).includes(v) ? (v as T) : null;
}

export function toClassification(
  answers: Record<string, Answer>,
  input: Pick<ClassifyInput, "fromAddress" | "fromName" | "subject">,
): Classification {
  const categoryAnswer = answers[FIELD.category];
  const category = oneOf<Category>(CATEGORIES, answerValue(categoryAnswer));
  if (!category) throw new ClassificationError("Clairic 未给出有效类别");
  const confidence = clamp01(categoryAnswer?.confidence);

  const importance =
    oneOf<Importance>(IMPORTANCE, answerValue(answers[FIELD.importance])) ?? "normal";

  const rawSummary = answerValue(answers[FIELD.summary]);
  const summary =
    typeof rawSummary === "string" && rawSummary.trim()
      ? truncate(singleLine(rawSummary), 300)
      : `${input.fromName || input.fromAddress}：${input.subject || "(无主题)"}`;

  const keyInfo: KeyInfo = {};
  const code = cleanVerificationCode(answerValue(answers[FIELD.verificationCode]));
  if (code) keyInfo.verificationCode = code;
  const amount = cleanShort(answerValue(answers[FIELD.amount]), 40);
  if (amount) keyInfo.amount = amount;
  const deadline = cleanShort(answerValue(answers[FIELD.deadline]), 40);
  if (deadline) keyInfo.deadline = deadline;
  const tracking = cleanShort(answerValue(answers[FIELD.trackingNumber]), 40);
  if (tracking) keyInfo.trackingNumber = tracking;

  const rawFollowUp = answerValue(answers[FIELD.needsFollowUp]);
  const needsFollowUp =
    category === "verification" ? false : rawFollowUp === true || rawFollowUp === "true";

  return {
    category,
    importance,
    confidence,
    summary,
    keyPoints: [],
    keyInfo,
    reason: `Clairic 判断，类别置信度 ${Math.round(confidence * 100)}%`,
    needsFollowUp,
  };
}
