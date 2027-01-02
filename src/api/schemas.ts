import { z } from "zod";
import { RANGES, type RangeKey } from "../dashboard/query";
import { FOLLOW_UP_TRANSITIONS } from "../domain/message-state";
import {
  ACTIONS,
  API_SCOPES,
  CATEGORIES,
  DEVICE_PLATFORMS,
  DIRECTIONS,
  FOLLOW_UP_STATUSES,
  IMPORTANCE,
} from "../domain/types";
import { MAIL_BATCH_LIMIT, MAIL_SEARCH_LIMIT } from "./contract";
import { BATCH_OPS, KEY_INFO_FIELDS, MAILBOX_VIEWS, type V1MessageQuery } from "./mailbox-repo";

const UUID_LIKE = /^[0-9a-f-]{8,64}$/i;

export const MailAddressSchema = z.object({
  address: z.email().transform((v) => v.toLowerCase()),
  name: z.string().trim().max(120).optional(),
});

const enabledFilter = z
  .enum(["1", "true", "0", "false"])
  .optional()
  .catch(undefined)
  .transform((v) => (v === "1" || v === "true" ? true : undefined));

const V1MessageQuerySchema = z.object({
  range: z
    .enum(Object.keys(RANGES) as [RangeKey, ...RangeKey[]])
    .optional()
    .catch(undefined),
  outcome: z.enum(ACTIONS).optional().catch(undefined),
  view: z.enum(MAILBOX_VIEWS).catch("focus"),
  direction: z.enum(DIRECTIONS).optional().catch(undefined),
  followUp: z.enum(FOLLOW_UP_STATUSES).optional().catch(undefined),
  category: z
    .enum([...CATEGORIES, "unclassified"])
    .optional()
    .catch(undefined),
  importance: z.enum(IMPORTANCE).optional().catch(undefined),
  unreadOnly: enabledFilter,
  readOnly: enabledFilter,
  hasAttachments: enabledFilter,
  hasKeyInfo: z.enum(KEY_INFO_FIELDS).optional().catch(undefined),
  threadId: z.string().trim().min(1).max(255).optional().catch(undefined),
  q: z
    .string()
    .trim()
    .max(MAIL_SEARCH_LIMIT)
    .optional()
    .catch(undefined)
    .transform((v) => v || undefined),
  cursor: z
    .string()
    .optional()
    .catch(undefined)
    .transform((v) => {
      if (!v) return undefined;
      const i = v.lastIndexOf("|");
      if (i <= 0) return undefined;
      const receivedAt = v.slice(0, i);
      const id = v.slice(i + 1);
      return Number.isNaN(Date.parse(receivedAt)) || !id ? undefined : { receivedAt, id };
    }),
  limit: z.coerce.number().int().min(1).max(100).catch(50),
});

export function parseV1MessageQuery(params: URLSearchParams): V1MessageQuery {
  const q = V1MessageQuerySchema.parse(Object.fromEntries(params.entries()));
  const out: V1MessageQuery = { view: q.view, limit: q.limit };
  if (q.range) out.range = q.range;
  if (q.outcome) out.outcome = q.outcome;
  if (q.direction) out.direction = q.direction;
  if (q.followUp) out.followUp = q.followUp;
  if (q.category) out.category = q.category;
  if (q.importance) out.importance = q.importance;
  if (q.hasAttachments) out.hasAttachments = true;
  if (q.unreadOnly) out.unreadOnly = true;
  else if (q.readOnly) out.readOnly = true;
  if (q.hasKeyInfo) out.hasKeyInfo = q.hasKeyInfo;
  if (q.threadId) out.threadId = q.threadId;
  if (q.q) out.q = q.q;
  if (q.cursor) out.cursor = q.cursor;
  return out;
}

export function parseSyncQuery(params: URLSearchParams): {
  afterSeq: number;
  cursor?: { seq: number; id: string };
  limit: number;
} {
  const afterSeq = z.coerce.number().int().min(0).catch(0).parse(params.get("afterSeq"));
  const rawCursor = params.get("cursor");
  let cursor: { seq: number; id: string } | undefined;
  if (rawCursor) {
    const i = rawCursor.lastIndexOf("|");
    if (i > 0) {
      const seq = Number(rawCursor.slice(0, i));
      const id = rawCursor.slice(i + 1);
      if (Number.isSafeInteger(seq) && seq >= 0 && id) cursor = { seq, id };
    }
  }
  const limit = z.coerce.number().int().min(1).max(200).catch(100).parse(params.get("limit"));
  return { afterSeq, ...(cursor ? { cursor } : {}), limit };
}

export const PatchMessageSchema = z
  .object({
    isRead: z.boolean().optional(),
    isStarred: z.boolean().optional(),
    followUp: z.enum(FOLLOW_UP_STATUSES).optional(),
    expectedFollowUp: z.enum(FOLLOW_UP_STATUSES).optional(),
    archived: z.boolean().optional(),
    snoozedUntil: z.iso.datetime().nullable().optional(),
    action: z.enum(ACTIONS).optional(),
  })
  .strict()
  .refine((patch) => patch.expectedFollowUp === undefined || patch.followUp !== undefined, {
    path: ["expectedFollowUp"],
    message: "校验原跟进状态时必须同时指定目标跟进状态",
  });

export const BatchMessagesSchema = z
  .object({
    ids: z.array(z.string().regex(UUID_LIKE)).min(1).max(MAIL_BATCH_LIMIT),
    op: z.enum(BATCH_OPS),
    expectedFollowUpById: z
      .record(z.string().regex(UUID_LIKE), z.enum(FOLLOW_UP_TRANSITIONS.clear_follow_up.from))
      .optional(),
  })
  .refine(
    ({ ids, op, expectedFollowUpById }) => {
      if (op !== "clear_follow_up") return expectedFollowUpById === undefined;
      return (
        expectedFollowUpById !== undefined &&
        Object.keys(expectedFollowUpById).length === new Set(ids).size &&
        ids.every((id) => Object.hasOwn(expectedFollowUpById, id))
      );
    },
    {
      path: ["expectedFollowUpById"],
      message: "仅批量清除跟进时需要提供每封邮件的原跟进状态",
    },
  );

export const FeedbackSchema = z.object({
  action: z.enum(ACTIONS),
  createSenderRule: z
    .object({
      match: z.enum(["address", "domain"]).default("address"),
      // 与 SenderRuleSchema.note 上限一致
      note: z.string().trim().max(100).optional(),
    })
    .optional(),
});

export const CreateDraftSchema = z.object({
  id: z.string().regex(UUID_LIKE).optional(),
  threadId: z.string().trim().max(255).nullable().optional(),
  replyToMessageId: z.string().regex(UUID_LIKE).nullable().optional(),
  forwardOfMessageId: z.string().regex(UUID_LIKE).nullable().optional(),
  fromAddress: z
    .email()
    .transform((v) => v.toLowerCase())
    .nullable()
    .optional(),
  fromName: z.string().trim().max(120).nullable().optional(),
  to: z.array(MailAddressSchema).max(50).optional(),
  cc: z.array(MailAddressSchema).max(50).optional(),
  bcc: z.array(MailAddressSchema).max(50).optional(),
  subject: z.string().max(300).optional(),
  textBody: z.string().max(200_000).optional(),
  htmlBody: z.string().max(500_000).nullable().optional(),
  attachmentIds: z.array(z.string().regex(UUID_LIKE)).max(20).optional(),
});

export const UpdateDraftSchema = z.object({
  fromAddress: z
    .email()
    .transform((v) => v.toLowerCase())
    .nullable()
    .optional(),
  fromName: z.string().trim().max(120).nullable().optional(),
  to: z.array(MailAddressSchema).max(50).optional(),
  cc: z.array(MailAddressSchema).max(50).optional(),
  bcc: z.array(MailAddressSchema).max(50).optional(),
  subject: z.string().max(300).optional(),
  textBody: z.string().max(200_000).optional(),
  htmlBody: z.string().max(500_000).nullable().optional(),
  attachmentIds: z.array(z.string().regex(UUID_LIKE)).max(20).optional(),
});

export const SendMailSchema = z.object({
  from: MailAddressSchema.optional(),
  to: z.array(MailAddressSchema).min(1).max(50),
  cc: z.array(MailAddressSchema).max(50).optional(),
  bcc: z.array(MailAddressSchema).max(50).optional(),
  subject: z.string().trim().min(1).max(300),
  textBody: z.string().max(200_000).default(""),
  htmlBody: z.string().max(500_000).nullable().optional(),
  replyToMessageId: z.string().regex(UUID_LIKE).nullable().optional(),
  attachmentIds: z.array(z.string().regex(UUID_LIKE)).max(20).optional(),
});

export const SendDraftSchema = z.strictObject({
  // An omitted field would miss a newly added Cc or Bcc. Require the whole
  // envelope when supplied, including empty recipient lists.
  expectedRecipients: SendMailSchema.pick({ to: true, cc: true, bcc: true })
    .required()
    .strict()
    .optional(),
});

export const AiDraftSchema = z.object({
  instruction: z.string().trim().min(1).max(1000),
  tone: z.enum(["professional", "casual", "concise", "friendly", "firm"]).optional(),
  language: z.string().trim().max(32).optional(),
  saveAsDraft: z.boolean().default(true),
});

export const AiPolishSchema = z.object({
  instruction: z.string().trim().min(1).max(1000),
  tone: z.enum(["professional", "casual", "concise", "friendly", "firm"]).optional(),
  language: z.string().trim().max(32).optional(),
  applyToDraft: z.boolean().default(false),
});

export const CreateTokenSchema = z.object({
  name: z.string().trim().min(1).max(80),
  scopes: z.array(z.enum(API_SCOPES)).min(1),
  devicePublicKey: z.string().trim().min(1).max(200),
  expiresAt: z.iso.datetime().nullable().optional(),
});

export const UpsertDeviceSchema = z.object({
  id: z.string().trim().min(1).max(64).optional(),
  platform: z.enum(DEVICE_PLATFORMS),
  token: z.string().trim().min(1).max(1024),
  label: z.string().trim().max(80).optional(),
  enabled: z.boolean().optional(),
});

export const RefreshGlanceSchema = z.strictObject({
  windowHours: z.number().int().min(1).max(168).optional(),
});

export const PatchGlanceTodoSchema = z.strictObject({
  status: z.enum(["open", "done", "dismissed"]),
  markMessagesRead: z.boolean().optional(),
});
