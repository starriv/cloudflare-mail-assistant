import type { Config } from "../config";
import type { Category } from "../domain/types";
import type { CategoryPolicy, Rules, SenderRule, Settings } from "./schema";

export const DEFAULT_CATEGORY_DESCRIPTIONS: Record<Category, string> = {
  verification: "验证码、登录确认、一次性链接",
  action_required: "需要本人在期限内处理（账单到期、合同签署、面试安排、安全告警）",
  personal: "真人写给本人的邮件",
  transaction: "订单、收据、发货、退款、账单明细",
  notification: "服务通知、系统提醒、动态更新",
  newsletter: "订阅的资讯、周报",
  promotion: "营销、优惠、广告",
  spam: "未经请求的垃圾邮件、诈骗",
  phishing: "冒充机构索要密码、验证码、付款或诱导点击",
};

const DEFAULT_CATEGORY_POLICY: Record<Category, Omit<CategoryPolicy, "description">> = {
  verification: { action: "forward", review: false },
  action_required: { action: "forward", review: true },
  personal: { action: "forward", review: true },
  transaction: { action: "digest", review: false },
  notification: { action: "digest", review: false },
  newsletter: { action: "digest", review: false },
  promotion: { action: "digest", review: false },
  spam: { action: "quarantine", review: true },
  phishing: { action: "quarantine", review: true },
};

export type EnvDefaults = Pick<
  Config,
  | "sender"
  | "classifierMode"
  | "llmModel"
  | "clairicModel"
  | "maxBodyChars"
  | "clairicMaxBodyChars"
  | "aiGateway"
  | "immediateDelivery"
  | "retentionDays"
  | "allowlist"
  | "blocklist"
  | "spamConfidenceThreshold"
  | "escalationConfidence"
>;

export function defaultSettings(env: EnvDefaults): Settings {
  return {
    senderName: env.sender.name,
    classifierMode: env.classifierMode,
    llmModel: env.llmModel,
    clairicModel: env.clairicModel,
    maxBodyChars: env.maxBodyChars,
    clairicMaxBodyChars: env.clairicMaxBodyChars,
    aiGatewayId: env.aiGateway?.id ?? "",
    aiGatewayCollectLog: env.aiGateway?.collectLog ?? false,
    immediateDelivery: env.immediateDelivery,
    retentionDays: env.retentionDays,
    telegramSummaries: false,
    telegramDigests: false,
    telegramQuiet: true,
  };
}

export function defaultRules(env: EnvDefaults): Rules {
  return {
    senderRules: [
      ...env.allowlist.map((entry, i) => listEntryRule(entry, "trust", `allow${i}`)),
      ...env.blocklist.map((entry, i) => listEntryRule(entry, "quarantine", `block${i}`)),
    ],
    categories: Object.fromEntries(
      (Object.keys(DEFAULT_CATEGORY_POLICY) as Category[]).map((c) => [
        c,
        { description: DEFAULT_CATEGORY_DESCRIPTIONS[c], ...DEFAULT_CATEGORY_POLICY[c] },
      ]),
    ) as Rules["categories"],
    guidance: "",
    quarantineMinConfidence: env.spamConfidenceThreshold,
    escalationConfidence: env.escalationConfidence,
    reviewHighImportance: true,
    forwardHighImportance: true,
    forwardVerification: true,
  };
}

function listEntryRule(entry: string, action: SenderRule["action"], seed: string): SenderRule {
  const isDomain = entry.startsWith("@");
  return {
    id: `env${seed}`.padEnd(6, "0"),
    enabled: true,
    match: isDomain ? "domain" : "address",
    value: isDomain ? entry.slice(1) : entry,
    action,
    note: "来自 wrangler.jsonc",
  };
}
