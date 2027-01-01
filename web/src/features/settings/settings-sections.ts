import type { Rules, Settings } from "@server/policy/schema";
import type { FieldErrors } from "@/features/policy/use-policy-draft";

export const SETTINGS_SECTIONS = [
  "delivery",
  "outbound",
  "ai",
  "telegram",
  "tokens",
  "system",
  "preferences",
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export const DEFAULT_SETTINGS_SECTION: SettingsSection = "delivery";

export const AI_TABS = ["models", "senders", "categories", "thresholds"] as const;
export type AiTab = (typeof AI_TABS)[number];
export type RulesSubTab = Exclude<AiTab, "models">;
export const DEFAULT_AI_TAB: AiTab = "models";

const SECTION_FIELDS: Record<SettingsSection, readonly (keyof Settings)[]> = {
  delivery: ["immediateDelivery", "senderName"],
  outbound: [],
  ai: [
    "classifierMode",
    "llmModel",
    "clairicModel",
    "maxBodyChars",
    "clairicMaxBodyChars",
    "aiGatewayId",
    "aiGatewayCollectLog",
    "glanceEnabled",
    "glanceWindowHours",
    "glanceMaxMessages",
  ],
  telegram: ["telegramSummaries", "telegramQuiet"],
  tokens: [],
  system: ["retentionDays"],
  preferences: [],
};

export function parseSettingsSection(search: string): SettingsSection {
  const raw = new URLSearchParams(search).get("section");
  if (raw === "gateway") return "ai";
  if (raw && (SETTINGS_SECTIONS as readonly string[]).includes(raw)) {
    return raw as SettingsSection;
  }
  return DEFAULT_SETTINGS_SECTION;
}

export function parseAiTab(search: string): AiTab {
  const raw = new URLSearchParams(search).get("tab");
  if (raw && (AI_TABS as readonly string[]).includes(raw)) {
    return raw as AiTab;
  }
  return DEFAULT_AI_TAB;
}

export function isPolicySection(section: SettingsSection): boolean {
  return SECTION_FIELDS[section].length > 0;
}

export function sectionHasError(section: SettingsSection, errors: FieldErrors): boolean {
  return SECTION_FIELDS[section].some((key) => Boolean(errors[key]));
}

export function sectionForError(errors: FieldErrors): SettingsSection | null {
  for (const section of SETTINGS_SECTIONS) {
    if (sectionHasError(section, errors)) return section;
  }
  return null;
}

export function sectionIsDirty(
  section: SettingsSection,
  draft: Settings,
  server: Settings,
): boolean {
  return SECTION_FIELDS[section].some((key) => draft[key] !== server[key]);
}

export function applySectionDefaults(
  section: SettingsSection,
  current: Settings,
  defaults: Settings,
): Settings {
  if (!isPolicySection(section)) return current;
  const next: Settings = { ...current };
  for (const key of SECTION_FIELDS[section]) {
    (next as Record<keyof Settings, Settings[keyof Settings]>)[key] = defaults[key];
  }
  return next;
}

export function sectionMatchesDefaults(
  section: SettingsSection,
  current: Settings,
  defaults: Settings,
): boolean {
  return SECTION_FIELDS[section].every((key) => current[key] === defaults[key]);
}

export function tabForRulesError(errors: FieldErrors): RulesSubTab | null {
  const keys = Object.keys(errors);
  if (keys.length === 0) return null;
  if (keys.some((k) => k.startsWith("senderRules"))) return "senders";
  if (keys.some((k) => k.startsWith("categories") || k === "guidance")) return "categories";
  return "thresholds";
}

export function applyRulesTabDefaults(tab: RulesSubTab, current: Rules, defaults: Rules): Rules {
  if (tab === "senders") {
    return { ...current, senderRules: structuredClone(defaults.senderRules) };
  }
  if (tab === "categories") {
    return {
      ...current,
      guidance: defaults.guidance,
      categories: structuredClone(defaults.categories),
    };
  }
  return {
    ...current,
    quarantineMinConfidence: defaults.quarantineMinConfidence,
    escalationConfidence: defaults.escalationConfidence,
    forwardVerification: defaults.forwardVerification,
    forwardHighImportance: defaults.forwardHighImportance,
    reviewHighImportance: defaults.reviewHighImportance,
  };
}

export function rulesTabMatchesDefaults(
  tab: RulesSubTab,
  current: Rules,
  defaults: Rules,
): boolean {
  if (tab === "senders") {
    return JSON.stringify(current.senderRules) === JSON.stringify(defaults.senderRules);
  }
  if (tab === "categories") {
    return (
      current.guidance === defaults.guidance &&
      JSON.stringify(current.categories) === JSON.stringify(defaults.categories)
    );
  }
  return (
    current.quarantineMinConfidence === defaults.quarantineMinConfidence &&
    current.escalationConfidence === defaults.escalationConfidence &&
    current.forwardVerification === defaults.forwardVerification &&
    current.forwardHighImportance === defaults.forwardHighImportance &&
    current.reviewHighImportance === defaults.reviewHighImportance
  );
}

export function needsRetentionConfirmation(current: Settings, saved: Settings) {
  return current.retentionDays < saved.retentionDays;
}

export function updateSetting<K extends keyof Settings>(
  current: Settings,
  key: K,
  value: Settings[K],
): Settings {
  const next = { ...current, [key]: value };
  if (key === "aiGatewayId" && !next.aiGatewayId.trim()) next.aiGatewayCollectLog = false;
  return next;
}

export function changedRuleTabs(current: Rules, saved: Rules): RulesSubTab[] {
  return AI_TABS.filter(
    (tab): tab is RulesSubTab => tab !== "models" && !rulesTabMatchesDefaults(tab, current, saved),
  );
}
