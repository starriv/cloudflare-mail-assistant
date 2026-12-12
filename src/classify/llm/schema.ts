import { z } from "zod";
import { CATEGORIES, type Classification, IMPORTANCE } from "../../domain/types";
import { singleLine, truncate } from "../../lib/text";
import { cleanShort, cleanVerificationCode } from "../sanitize";

const shortField = (max: number) =>
  z
    .unknown()
    .optional()
    .transform((v) => cleanShort(v, max));

const verificationCode = z
  .unknown()
  .optional()
  .transform((v) => cleanVerificationCode(v));

export const ClassificationSchema = z
  .object({
    category: z.enum(CATEGORIES),
    importance: z.enum(IMPORTANCE).catch("normal"),
    confidence: z.coerce.number().min(0).max(1).catch(0.5),
    summary: z
      .string()
      .transform((s) => truncate(singleLine(s), 300))
      .pipe(z.string().min(1)),
    keyPoints: z
      .array(z.string())
      .catch([])
      .transform((a) =>
        a
          .map((s) => singleLine(s))
          .filter(Boolean)
          .slice(0, 5)
          .map((s) => truncate(s, 120)),
      ),
    keyInfo: z
      .object({
        verificationCode,
        amount: shortField(40),
        deadline: shortField(40),
        trackingNumber: shortField(40),
      })
      .catch({
        verificationCode: undefined,
        amount: undefined,
        deadline: undefined,
        trackingNumber: undefined,
      }),
    reason: z
      .string()
      .catch("")
      .transform((s) => truncate(singleLine(s), 120)),
    needsFollowUp: z.boolean().catch(false),
  })
  .transform(
    (c): Classification => ({
      ...c,
      needsFollowUp: c.category === "verification" ? false : c.needsFollowUp,
      keyInfo: Object.fromEntries(
        Object.entries(c.keyInfo).filter(([, v]) => v !== undefined),
      ) as Classification["keyInfo"],
    }),
  );

export const CLASSIFICATION_JSON_SCHEMA = {
  type: "object",
  properties: {
    category: { type: "string", enum: [...CATEGORIES] },
    importance: { type: "string", enum: [...IMPORTANCE] },
    confidence: { type: "number", minimum: 0, maximum: 1 },
    summary: { type: "string" },
    keyPoints: { type: "array", items: { type: "string" }, maxItems: 5 },
    keyInfo: {
      type: "object",
      properties: {
        verificationCode: { type: ["string", "null"] },
        amount: { type: ["string", "null"] },
        deadline: { type: ["string", "null"] },
        trackingNumber: { type: ["string", "null"] },
      },
    },
    reason: { type: "string" },
    needsFollowUp: { type: "boolean" },
  },
  required: [
    "category",
    "importance",
    "confidence",
    "summary",
    "keyPoints",
    "keyInfo",
    "reason",
    "needsFollowUp",
  ],
} as const;
