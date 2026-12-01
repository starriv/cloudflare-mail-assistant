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
import type { PolicyStore, VersionMeta } from "./store";

export interface Policy {
  settings: Settings;
  rules: Rules;
  settingsVersion: number | null;
  rulesVersion: number | null;
}

export interface Resolved<K extends PolicyKind> {
  data: PolicyData[K];
  meta: VersionMeta | null;
  invalid: boolean;
}

export function defaultsFor<K extends PolicyKind>(kind: K, env: EnvDefaults): PolicyData[K] {
  return (kind === "settings" ? defaultSettings(env) : defaultRules(env)) as PolicyData[K];
}

export function normalize<K extends PolicyKind>(
  kind: K,
  stored: unknown,
  defaults: PolicyData[K],
): PolicyData[K] | null {
  if (!stored || typeof stored !== "object") return null;
  const raw = stored as Record<string, unknown>;
  const merged =
    kind === "rules" &&
    raw.categories &&
    typeof raw.categories === "object" &&
    !Array.isArray(raw.categories)
      ? {
          ...defaults,
          ...raw,
          categories: {
            ...(defaults as Rules).categories,
            ...(raw.categories as Record<string, unknown>),
          },
        }
      : { ...defaults, ...raw };
  const parsed = POLICY_SCHEMAS[kind].safeParse(merged);
  return parsed.success ? (parsed.data as PolicyData[K]) : null;
}

export async function resolve<K extends PolicyKind>(
  store: PolicyStore,
  kind: K,
  env: EnvDefaults,
  logger: Logger,
): Promise<Resolved<K>> {
  const defaults = defaultsFor(kind, env);
  try {
    const latest = await store.latest(kind);
    if (!latest) return { data: defaults, meta: null, invalid: false };
    const { data, ...meta } = latest;
    const ok = normalize(kind, data, defaults);
    if (ok) return { data: ok, meta, invalid: false };
    logger.error("policy_invalid", { kind, version: latest.version });
    return { data: defaults, meta, invalid: true };
  } catch (err) {
    logger.error("policy_load_failed", { kind, ...errorFields(err) });
    return { data: defaults, meta: null, invalid: false };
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
    settings: s.data,
    rules: r.data,
    settingsVersion: s.invalid ? null : (s.meta?.version ?? null),
    rulesVersion: r.invalid ? null : (r.meta?.version ?? null),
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
