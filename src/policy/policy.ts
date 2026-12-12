import type { Config } from "../config";
import { errorFields, type Logger } from "../lib/logger";
import { defaultRules, defaultSettings, type EnvDefaults } from "./defaults";
import {
  POLICY_SCHEMAS,
  type PolicyData,
  type PolicyKind,
  type Rules,
  type Settings,
} from "./schema";
import type { PolicyMeta, PolicyStore } from "./store";

export interface Policy {
  settings: Settings;
  rules: Rules;
}

export interface Resolved<K extends PolicyKind> {
  data: PolicyData[K];
  meta: PolicyMeta | null;
  invalid: boolean;
}

export function defaultsFor<K extends PolicyKind>(kind: K, env: EnvDefaults): PolicyData[K] {
  return (kind === "settings" ? defaultSettings(env) : defaultRules(env)) as PolicyData[K];
}

function mergeDefaults<K extends PolicyKind>(
  kind: K,
  stored: unknown,
  defaults: PolicyData[K],
): unknown {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return stored;
  const raw = stored as Record<string, unknown>;
  if (
    kind === "rules" &&
    raw.categories &&
    typeof raw.categories === "object" &&
    !Array.isArray(raw.categories)
  ) {
    return {
      ...defaults,
      ...raw,
      categories: {
        ...(defaults as Rules).categories,
        ...(raw.categories as Record<string, unknown>),
      },
    };
  }
  return { ...defaults, ...raw };
}

export async function resolve<K extends PolicyKind>(
  store: PolicyStore,
  kind: K,
  env: EnvDefaults,
  logger: Logger,
  options: { strict?: boolean } = {},
): Promise<Resolved<K>> {
  const defaults = defaultsFor(kind, env);
  try {
    const stored = await store.get(kind);
    if (!stored) return { data: defaults, meta: null, invalid: false };
    const { data, ...meta } = stored;
    // 清理依赖用户保存的保留天数。已有配置缺少这个值时不能按默认天数删信。
    if (
      options.strict &&
      kind === "settings" &&
      (!data || typeof data !== "object" || !Object.hasOwn(data, "retentionDays"))
    ) {
      throw new Error("保存的配置缺少邮件保留天数");
    }
    const parsed = POLICY_SCHEMAS[kind].safeParse(mergeDefaults(kind, data, defaults));
    if (parsed.success) {
      return { data: parsed.data as PolicyData[K], meta, invalid: false };
    }
    if (options.strict) throw new Error(`保存的配置无效：${kind}`);
    logger.error("policy_invalid", { kind });
    return { data: defaults, meta, invalid: true };
  } catch (err) {
    logger.error("policy_load_failed", { kind, ...errorFields(err) });
    if (options.strict) throw err;
    return { data: defaults, meta: null, invalid: true };
  }
}

export async function loadPolicy(
  store: PolicyStore,
  env: EnvDefaults,
  logger: Logger,
): Promise<Policy> {
  const [s, r] = await Promise.all([
    resolve(store, "settings", env, logger),
    resolve(store, "rules", env, logger),
  ]);
  return {
    // 设置不可用时仍接收邮件，但不要擅自开启批量分析。
    settings: s.invalid ? { ...s.data, glanceEnabled: false } : s.data,
    rules: r.data,
  };
}

export function applySettings(base: Config, s: Settings): Config {
  return {
    ...base,
    sender: { ...base.sender, name: s.senderName },
    classifierMode: s.classifierMode,
    llmModel: s.llmModel,
    clairicModel: s.clairicModel,
    maxBodyChars: s.maxBodyChars,
    clairicMaxBodyChars: s.clairicMaxBodyChars,
    aiGateway: s.aiGatewayId ? { id: s.aiGatewayId, collectLog: s.aiGatewayCollectLog } : null,
    immediateDelivery: s.immediateDelivery,
    retentionDays: s.retentionDays,
  };
}
