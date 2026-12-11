import { z } from "zod";
import { ACTIONS, CATEGORIES, type Category } from "../domain/types";

export const CLASSIFIER_MODES = ["tiered", "llm", "clairic"] as const;
export type ClassifierMode = (typeof CLASSIFIER_MODES)[number];

export const DELIVERY_MODES = ["summary", "forward", "both"] as const;
export type ImmediateDelivery = (typeof DELIVERY_MODES)[number];

const MODEL_ID = /^@[\w-]+\/[\w./-]+$/;

export const SettingsSchema = z.object({
  senderName: z.string().trim().min(1, "不能为空").max(40, "不超过 40 个字"),
  classifierMode: z.enum(CLASSIFIER_MODES),
  llmModel: z
    .string()
    .trim()
    .regex(MODEL_ID, "模型名形如 @cf/meta/llama-3.3-70b-instruct-fp8-fast"),
  clairicModel: z.string().trim().regex(MODEL_ID, "模型名形如 @cf/cloudflare/clairic"),
  maxBodyChars: z.number().int("请输入整数").min(500, "至少 500").max(50_000, "不超过 50000"),
  clairicMaxBodyChars: z
    .number()
    .int("请输入整数")
    .min(500, "至少 500")
    .max(50_000, "不超过 50000"),
  aiGatewayId: z
    .string()
    .trim()
    .max(64, "不超过 64 个字符")
    .regex(/^[a-z0-9-]*$/i, "只能包含字母、数字和连字符"),
  aiGatewayCollectLog: z.boolean(),
  immediateDelivery: z.enum(DELIVERY_MODES),
  retentionDays: z.number().int("请输入整数").min(1, "至少 1 天").max(3650, "不超过 3650 天"),
  telegramSummaries: z.boolean(),
  telegramQuiet: z.boolean(),
  glanceEnabled: z.boolean(),
  glanceWindowHours: z.number().int("请输入整数").min(1, "至少 1 小时").max(168, "不超过 168 小时"),
  glanceMaxMessages: z.number().int("请输入整数").min(5, "至少 5 封").max(100, "不超过 100 封"),
});
export type Settings = z.infer<typeof SettingsSchema>;

export const SENDER_MATCHES = ["address", "domain", "subject"] as const;
export type SenderMatch = (typeof SENDER_MATCHES)[number];

export const SENDER_ACTIONS = ["trust", "inbox", "quarantine"] as const;
export type SenderAction = (typeof SENDER_ACTIONS)[number];

export const SenderRuleSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9]{6,32}$/),
    enabled: z.boolean(),
    match: z.enum(SENDER_MATCHES),
    value: z.string().trim().toLowerCase().min(1, "不能为空").max(200, "不超过 200 个字符"),
    action: z.enum(SENDER_ACTIONS),
    note: z.string().trim().max(100, "不超过 100 个字"),
  })
  .superRefine((r, ctx) => {
    if (r.match === "address" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r.value)) {
      ctx.addIssue({
        code: "custom",
        path: ["value"],
        message: "格式：boss@corp.com",
      });
    }
    if (r.match === "domain" && !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(r.value)) {
      ctx.addIssue({
        code: "custom",
        path: ["value"],
        message: "格式：github.com",
      });
    }
    if (r.match === "subject" && r.action === "trust") {
      ctx.addIssue({
        code: "custom",
        path: ["action"],
        message: "主题规则不能设为信任",
      });
    }
  });
export type SenderRule = z.infer<typeof SenderRuleSchema>;

export const CategoryPolicySchema = z.object({
  description: z.string().trim().min(1, "不能为空").max(300, "不超过 300 个字"),
  action: z.enum(ACTIONS),
  review: z.boolean(),
});
export type CategoryPolicy = z.infer<typeof CategoryPolicySchema>;

const ratio = z.number().min(0, "不小于 0%").max(1, "不大于 100%");

export const RulesSchema = z.object({
  senderRules: z.array(SenderRuleSchema).max(200, "最多 200 条"),
  categories: z.object(
    Object.fromEntries(CATEGORIES.map((c) => [c, CategoryPolicySchema])) as Record<
      Category,
      typeof CategoryPolicySchema
    >,
  ),
  guidance: z.string().trim().max(1000, "不超过 1000 个字"),
  quarantineMinConfidence: ratio,
  escalationConfidence: ratio,
  reviewHighImportance: z.boolean(),
  forwardHighImportance: z.boolean(),
  forwardVerification: z.boolean(),
});
export type Rules = z.infer<typeof RulesSchema>;

export const POLICY_KINDS = ["settings", "rules"] as const;
export type PolicyKind = (typeof POLICY_KINDS)[number];

export const POLICY_SCHEMAS = { settings: SettingsSchema, rules: RulesSchema } as const;
export type PolicyData = { settings: Settings; rules: Rules };

export interface FieldIssue {
  path: string;
  message: string;
}

export function issuesOf(err: z.ZodError): FieldIssue[] {
  return err.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
}
