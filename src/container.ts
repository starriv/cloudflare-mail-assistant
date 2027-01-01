import { WorkersAiDocumentExtractor } from "./adapters/ai-markdown";
import { SendEmailMailer } from "./adapters/cloudflare-email";
import { D1DashboardRepository } from "./adapters/d1-dashboard";
import { D1PolicyStore } from "./adapters/d1-policy-store";
import { D1MessageStore } from "./adapters/d1-store";
import { R2RawArchive, R2RawReader } from "./adapters/r2-archive";
import { ResendMailer } from "./adapters/resend";
import { WorkersAiMailAssistant } from "./api/ai-assistant";
import { D1AttachmentsRepository } from "./api/attachments-repo";
import { D1TokenStore } from "./api/auth";
import { D1DevicesRepository } from "./api/devices-repo";
import { D1DraftsRepository } from "./api/drafts-repo";
import { D1IdempotencyRepository } from "./api/idempotency-repo";
import { D1MailboxRepository } from "./api/mailbox-repo";
import { D1NonceStore } from "./api/request-signing";
import type { V1ApiDeps } from "./api/router";
import { createClassifier } from "./classify/factory";
import { instructionsFrom } from "./classify/instructions";
import type { AiRunner } from "./classify/runtime";
import { escalationPolicyFrom } from "./classify/tiered/escalation";
import { type Config, loadConfig, TELEGRAM_TOKEN_PATTERN } from "./config";
import { CloudflareAccessVerifier, LocalDevAccessVerifier } from "./dashboard/access";
import type { PolicyApiDeps } from "./dashboard/policy-api";
import type { DashboardDeps } from "./dashboard/router";
import { D1GlanceRepository } from "./glance/repository";
import { GlanceService } from "./glance/service";
import type { Logger } from "./lib/logger";
import { createChannels } from "./notify/factory";
import { TelegramApi } from "./notify/telegram/api";
import { OutboundSettings } from "./outbound/settings";
import type { EmailDeps } from "./pipeline/handle-email";
import type { MaintenanceDeps } from "./pipeline/run-maintenance";
import { DEFAULT_GLANCE_SETTINGS } from "./policy/defaults";
import { applySettings, loadPolicy, resolve } from "./policy/policy";
import type { Rules, Settings } from "./policy/schema";
import type { Classifier, DocumentExtractor } from "./ports";

const envConfig = (env: Env): Config => loadConfig(env as unknown as Record<string, unknown>);

function extractorFor(env: Env, config: Config, logger: Logger): DocumentExtractor {
  return new WorkersAiDocumentExtractor(env.AI, { gateway: config.aiGateway, logger });
}

function classifierFor(env: Env, config: Config, rules: Rules): Classifier {
  return createClassifier(env.AI as unknown as AiRunner, {
    mode: config.classifierMode,
    llmModel: config.llmModel,
    clairicModel: config.clairicModel,
    maxBodyChars: config.maxBodyChars,
    clairicMaxBodyChars: config.clairicMaxBodyChars,
    gateway: config.aiGateway,
    escalation: escalationPolicyFrom(rules),
    instructions: instructionsFrom(rules),
  });
}

export async function createEmailDeps(env: Env, logger: Logger): Promise<EmailDeps> {
  const base = envConfig(env);
  const policy = await loadPolicy(new D1PolicyStore(env.DB), base, logger);
  const config = applySettings(base, policy.settings);
  return {
    config,
    policy,
    classifier: classifierFor(env, config, policy.rules),
    extractor: extractorFor(env, config, logger),
    mailer: new SendEmailMailer(env.MAILER),
    channels: createChannels(config, policy.settings),
    store: new D1MessageStore(env.DB),
    archive: new R2RawArchive(env.RAW_MAIL),
    logger,
    now: () => new Date(),
    newId: () => crypto.randomUUID(),
  };
}

export async function createMaintenanceDeps(env: Env, logger: Logger): Promise<MaintenanceDeps> {
  const base = envConfig(env);
  const settings = await resolve(new D1PolicyStore(env.DB), "settings", base, logger, {
    strict: true,
  });
  const config = applySettings(base, settings.data);
  const glanceRepo = new D1GlanceRepository(env.DB);
  return {
    config,
    store: new D1MessageStore(env.DB),
    rawStorage: new R2RawReader(env.RAW_MAIL),
    purgeGlanceTodosBefore: (cutoff) => glanceRepo.purgeTodosBefore(cutoff),
    logger,
    now: () => new Date(),
  };
}

export function createGlanceServiceFromConfig(
  env: Env,
  config: Config,
  settings: Pick<Settings, "glanceEnabled" | "glanceWindowHours" | "glanceMaxMessages">,
  logger: Logger,
): GlanceService {
  return new GlanceService({
    repo: new D1GlanceRepository(env.DB),
    ai: env.AI as unknown as AiRunner,
    model: config.llmModel,
    gateway: config.aiGateway,
    timezone: config.timezone,
    config: {
      enabled: settings.glanceEnabled,
      windowHours: settings.glanceWindowHours,
      maxMessages: settings.glanceMaxMessages,
    },
    logger,
    now: () => new Date(),
  });
}

let cachedVerifier: { key: string; verifier: CloudflareAccessVerifier } | null = null;

function accessVerifier(teamDomain: string, aud: string): CloudflareAccessVerifier {
  const key = `${teamDomain}|${aud}`;
  if (cachedVerifier?.key !== key) {
    cachedVerifier = { key, verifier: new CloudflareAccessVerifier({ teamDomain, aud }) };
  }
  return cachedVerifier.verifier;
}

export function createDashboardDeps(
  env: Env,
  logger: Logger,
  waitUntil?: (promise: Promise<unknown>) => void,
): DashboardDeps {
  const vars = env as unknown as Record<string, unknown>;
  const str = (k: string) => (typeof vars[k] === "string" ? (vars[k] as string).trim() : "");
  const teamDomain = str("ACCESS_TEAM_DOMAIN");
  const aud = str("ACCESS_AUD");
  const devEmail = str("DEV_ACCESS_EMAIL");
  const repo = new D1DashboardRepository(env.DB);
  const raw = new R2RawReader(env.RAW_MAIL, env.DB);
  const now = () => new Date();
  return {
    access: devEmail
      ? new LocalDevAccessVerifier(devEmail)
      : teamDomain && aud
        ? accessVerifier(teamDomain, aud)
        : null,
    repo,
    raw,
    assets: env.ASSETS,
    policy: policyDeps(env, logger, repo, raw, teamDomain, now),
    outbound: createOutboundSettings(env),
    waitUntil,
    telegram: telegramDeps(env, logger, now),
    tokens: {
      tokens: new D1TokenStore(env.DB),
      logger,
      now,
    },
    // 惰性构建：只有命中 /mailbox 路由时才读取 Settings
    mailbox: () => createV1ApiDeps(env, logger, waitUntil),
    timezone: str("TIMEZONE") || "Asia/Shanghai",
    logger,
    now,
  };
}

export function createOutboundSettings(env: Env) {
  const vars = env as unknown as Record<string, unknown>;
  const str = (k: string) => (typeof vars[k] === "string" ? vars[k].trim() : "");
  return new OutboundSettings(
    env.DB,
    str("OUTBOUND_PROVIDER"),
    str("RESEND_API_KEY"),
    str("OUTBOUND_ENCRYPTION_KEY"),
    str("RESEND_WEBHOOK_SECRET"),
  );
}

export async function createV1ApiDeps(
  env: Env,
  logger: Logger,
  waitUntil?: (promise: Promise<unknown>) => void,
): Promise<V1ApiDeps> {
  const vars = env as unknown as Record<string, unknown>;
  const str = (k: string) => (typeof vars[k] === "string" ? (vars[k] as string).trim() : "");
  const teamDomain = str("ACCESS_TEAM_DOMAIN");

  const now = () => new Date();
  const newId = () => crypto.randomUUID();
  const rawReader = new R2RawReader(env.RAW_MAIL, env.DB);
  const archive = new R2RawArchive(env.RAW_MAIL);
  const dashboardRepo = new D1DashboardRepository(env.DB);

  // 与邮件管线一致：env 为基线，叠加看板 Settings（发件名、模型、AI Gateway、保留天数、AI 速览配置）
  let base: Config | null = null;
  let glanceConfig: { enabled: boolean; windowHours: number; maxMessages: number } = {
    enabled: false,
    windowHours: DEFAULT_GLANCE_SETTINGS.glanceWindowHours,
    maxMessages: DEFAULT_GLANCE_SETTINGS.glanceMaxMessages,
  };
  try {
    const envBase = envConfig(env);
    base = envBase;
    const settings = await resolve(new D1PolicyStore(env.DB), "settings", envBase, logger);
    base = applySettings(envBase, settings.data);
    glanceConfig = {
      enabled: !settings.invalid && settings.data.glanceEnabled,
      windowHours: settings.data.glanceWindowHours,
      maxMessages: settings.data.glanceMaxMessages,
    };
  } catch (err) {
    logger.warn("v1_api_partial_config", { error: String(err) });
  }

  const glanceRepo = new D1GlanceRepository(env.DB, newId);

  return {
    tokens: new D1TokenStore(env.DB, newId),
    nonces: new D1NonceStore(env.DB),
    mailbox: new D1MailboxRepository(env.DB),
    store: new D1MessageStore(env.DB),
    drafts: new D1DraftsRepository(env.DB, newId),
    attachments: new D1AttachmentsRepository(env.DB),
    idempotency: new D1IdempotencyRepository(env.DB),
    devices: new D1DevicesRepository(env.DB, newId),
    raw: {
      get: (key) => rawReader.get(key),
      put: async (key, data, meta) => {
        await env.RAW_MAIL.put(key, data, {
          httpMetadata: { contentType: meta.mimeType || "application/octet-stream" },
          customMetadata: meta,
        });
      },
      delete: (keys) => rawReader.delete(keys),
    },
    archive,
    // 仅在查询发信能力或实际发信时读取，查信不依赖发信服务。
    outbound: async () => {
      const {
        status: { provider },
        apiKey,
      } = await createOutboundSettings(env).read();
      if (provider === "cloudflare") return { provider, mailer: new SendEmailMailer(env.MAILER) };
      return {
        provider,
        mailer: provider === "resend" && apiKey ? new ResendMailer(apiKey) : null,
      };
    },
    ...(base
      ? {
          ai: new WorkersAiMailAssistant(
            env.AI as unknown as AiRunner,
            base.llmModel,
            base.aiGateway,
            25_000,
            base.clairicModel,
          ),
          glance: new GlanceService({
            repo: glanceRepo,
            ai: env.AI as unknown as AiRunner,
            model: base.llmModel,
            gateway: base.aiGateway,
            timezone: base.timezone,
            config: glanceConfig,
            logger,
            now,
          }),
        }
      : {}),
    glanceRepo,
    policy: policyDeps(env, logger, dashboardRepo, rawReader, teamDomain, now),
    sender: base?.sender ?? {
      address: str("SENDER_ADDRESS").toLowerCase(),
      name: str("SENDER_NAME") || "邮件助手",
    },
    destination: base?.destination ?? str("DESTINATION_ADDRESS").toLowerCase(),
    timezone: base?.timezone ?? (str("TIMEZONE") || "Asia/Shanghai"),
    retentionDays: base?.retentionDays ?? 30,
    maxAttachBytes: base?.maxAttachBytes ?? 10 * 1024 * 1024,
    logger,
    now,
    newId,
    ...(waitUntil ? { waitUntil } : {}),
  };
}

function policyDeps(
  env: Env,
  logger: Logger,
  repo: D1DashboardRepository,
  raw: R2RawReader,
  accessTeamDomain: string,
  now: () => Date,
): PolicyApiDeps | undefined {
  let base: Config;
  try {
    base = envConfig(env);
  } catch (err) {
    logger.error("policy_api_unavailable", { error: String(err) });
    return undefined;
  }
  const store = new D1PolicyStore(env.DB);
  return {
    store,
    env: base,
    readonly: {
      destination: base.destination,
      senderAddress: base.sender.address,
      timezone: base.timezone,
      trustedAuthservSuffix: base.trustedAuthservSuffix,
      accessTeamDomain,
    },
    repo,
    tester: {
      repo,
      readRaw: async (key) => {
        const obj = await raw.getWithMeta(key);
        if (!obj) return null;
        return {
          raw: new Uint8Array(await new Response(obj.body).arrayBuffer()),
          envelopeFrom: obj.meta.envelopeFrom,
        };
      },
      makeClassifier: async (rules) => {
        const settings = await resolve(store, "settings", base, logger);
        return classifierFor(env, applySettings(base, settings.data), rules);
      },
      makeExtractor: async () => {
        const settings = await resolve(store, "settings", base, logger);
        return extractorFor(env, applySettings(base, settings.data), logger);
      },
      config: base,
      logger,
      now,
    },
    logger,
    now,
  };
}

function telegramDeps(env: Env, logger: Logger, now: () => Date): DashboardDeps["telegram"] {
  let base: Config;
  try {
    base = envConfig(env);
  } catch {
    return undefined;
  }
  const raw = (env as unknown as Record<string, unknown>).TELEGRAM_BOT_TOKEN;
  const token =
    typeof raw === "string" && TELEGRAM_TOKEN_PATTERN.test(raw.trim()) ? raw.trim() : null;
  const store = new D1PolicyStore(env.DB);
  return {
    config: base,
    token,
    api: (t) => new TelegramApi(t),
    settings: async () => (await resolve(store, "settings", base, logger)).data,
    logger,
    now,
  };
}
