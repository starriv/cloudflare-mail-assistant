import { z } from "zod";
import {
  CLASSIFIER_MODES,
  type ClassifierMode,
  DELIVERY_MODES,
  type ImmediateDelivery,
} from "./policy/schema";

const LIST_ENTRY_PATTERN = /^(?:@[a-z0-9-]+(?:\.[a-z0-9-]+)+|[^@\s]+@[^@\s]+\.[^@\s]+)$/;

const csvList = z
  .string()
  .default("")
  .transform((s) =>
    s
      .split(",")
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean),
  )
  .refine((items) => items.every((x) => LIST_ENTRY_PATTERN.test(x)), {
    message: "每项必须是完整邮箱（a@b.com）或域名（@b.com）",
  });

const EnvSchema = z.object({
  DESTINATION_ADDRESS: z.email(),
  SENDER_ADDRESS: z.email(),
  SENDER_NAME: z.string().trim().min(1).default("邮件助手"),
  CLASSIFIER_MODE: z.enum(CLASSIFIER_MODES).default("tiered"),
  LLM_MODEL: z.string().trim().min(1).default("@cf/meta/llama-3.3-70b-instruct-fp8-fast"),
  CLAIRIC_MODEL: z.string().trim().min(1).default("@cf/cloudflare/clairic"),
  CLAIRIC_MAX_BODY_CHARS: z.coerce.number().int().min(500).max(50_000).default(2500),
  ESCALATION_CONFIDENCE: z.coerce.number().min(0).max(1).default(0.8),
  AI_GATEWAY_ID: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]*$/i, "只能包含字母、数字和连字符")
    .default(""),
  AI_GATEWAY_COLLECT_LOG: z.enum(["true", "false"]).default("false"),
  IMMEDIATE_DELIVERY: z.enum(DELIVERY_MODES).default("summary"),
  ALLOWLIST: csvList,
  BLOCKLIST: csvList,
  SPAM_CONFIDENCE_THRESHOLD: z.coerce.number().min(0).max(1).default(0.8),
  TRUSTED_AUTHSERV_SUFFIX: z.string().trim().toLowerCase().default("cloudflare.net"),
  MAX_BODY_CHARS: z.coerce.number().int().min(500).max(50_000).default(6000),
  RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(30),
  TIMEZONE: z.string().trim().default("Asia/Shanghai"),
});

export type { ImmediateDelivery };

export interface Config {
  destination: string;
  sender: { address: string; name: string };
  classifierMode: ClassifierMode;
  llmModel: string;
  clairicModel: string;
  escalationConfidence: number;
  clairicMaxBodyChars: number;
  aiGateway: AiGatewayConfig | null;
  immediateDelivery: ImmediateDelivery;
  allowlist: string[];
  blocklist: string[];
  spamConfidenceThreshold: number;
  trustedAuthservSuffix: string;
  maxBodyChars: number;
  retentionDays: number;
  timezone: string;
  maxAttachBytes: number;
  maxParseBytes: number;
  telegram: TelegramConfig | null;
  telegramIssue: string | null;
  dashboardUrl: string | null;
}

export interface TelegramConfig {
  token: string;
  chatId: string;
}

export interface AiGatewayConfig {
  id: string;
  collectLog: boolean;
}

export class ConfigError extends Error {
  override name = "ConfigError";
}

export function loadConfig(env: Record<string, unknown>): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new ConfigError(`配置无效：${issues}`);
  }
  const e = parsed.data;
  assertTimezone(e.TIMEZONE);
  return {
    destination: e.DESTINATION_ADDRESS.toLowerCase(),
    sender: { address: e.SENDER_ADDRESS.toLowerCase(), name: e.SENDER_NAME },
    classifierMode: e.CLASSIFIER_MODE,
    llmModel: e.LLM_MODEL,
    clairicModel: e.CLAIRIC_MODEL,
    escalationConfidence: e.ESCALATION_CONFIDENCE,
    clairicMaxBodyChars: e.CLAIRIC_MAX_BODY_CHARS,
    aiGateway: e.AI_GATEWAY_ID
      ? { id: e.AI_GATEWAY_ID, collectLog: e.AI_GATEWAY_COLLECT_LOG === "true" }
      : null,
    immediateDelivery: e.IMMEDIATE_DELIVERY,
    allowlist: e.ALLOWLIST,
    blocklist: e.BLOCKLIST,
    spamConfidenceThreshold: e.SPAM_CONFIDENCE_THRESHOLD,
    trustedAuthservSuffix: e.TRUSTED_AUTHSERV_SUFFIX,
    maxBodyChars: e.MAX_BODY_CHARS,
    retentionDays: e.RETENTION_DAYS,
    timezone: e.TIMEZONE,
    maxAttachBytes: 10 * 1024 * 1024,
    maxParseBytes: 15 * 1024 * 1024,
    ...loadTelegram(env),
    dashboardUrl: loadDashboardUrl(env.DASHBOARD_URL),
  };
}

export const TELEGRAM_TOKEN_PATTERN = /^\d{5,}:[\w-]{30,}$/;
const CHAT_ID_PATTERN = /^(-?\d{1,20}|@[A-Za-z][\w]{4,31})$/;

function loadTelegram(env: Record<string, unknown>): Pick<Config, "telegram" | "telegramIssue"> {
  const token = typeof env.TELEGRAM_BOT_TOKEN === "string" ? env.TELEGRAM_BOT_TOKEN.trim() : "";
  const chatId = typeof env.TELEGRAM_CHAT_ID === "string" ? env.TELEGRAM_CHAT_ID.trim() : "";
  if (!token && !chatId) return { telegram: null, telegramIssue: null };
  if (!token) return { telegram: null, telegramIssue: "未设置 TELEGRAM_BOT_TOKEN" };
  if (!TELEGRAM_TOKEN_PATTERN.test(token)) {
    return { telegram: null, telegramIssue: "TELEGRAM_BOT_TOKEN 格式错误" };
  }
  if (!chatId) return { telegram: null, telegramIssue: "未设置 TELEGRAM_CHAT_ID" };
  if (!CHAT_ID_PATTERN.test(chatId)) {
    return { telegram: null, telegramIssue: "TELEGRAM_CHAT_ID 格式错误" };
  }
  return { telegram: { token, chatId }, telegramIssue: null };
}

function loadDashboardUrl(v: unknown): string | null {
  if (typeof v !== "string" || !v.trim()) return null;
  try {
    const u = new URL(v.trim());
    return u.protocol === "https:" ? u.origin : null;
  } catch {
    return null;
  }
}

function assertTimezone(tz: string): void {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
  } catch {
    throw new ConfigError(`配置无效：TIMEZONE 不是有效时区 ${tz}`);
  }
}
