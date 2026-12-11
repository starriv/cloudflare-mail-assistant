import type { Settings } from "@server/policy/schema";
import type { FieldErrors } from "@/features/policy/use-policy-draft";

export const SETTINGS_SECTIONS = [
  "delivery",
  "ai",
  "gateway",
  "telegram",
  "tokens",
  "system",
  "preferences",
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export const DEFAULT_SETTINGS_SECTION: SettingsSection = "delivery";

const SECTION_FIELDS: Record<SettingsSection, readonly (keyof Settings)[]> = {
  delivery: ["immediateDelivery", "senderName"],
  ai: ["classifierMode", "llmModel", "clairicModel", "maxBodyChars", "clairicMaxBodyChars"],
  gateway: ["aiGatewayId", "aiGatewayCollectLog"],
  telegram: ["telegramSummaries", "telegramDigests", "telegramQuiet"],
  tokens: [],
  system: ["retentionDays"],
  preferences: [],
};

export function parseSettingsSection(search: string): SettingsSection {
  const raw = new URLSearchParams(search).get("section");
  if (raw && (SETTINGS_SECTIONS as readonly string[]).includes(raw)) {
    return raw as SettingsSection;
  }
  return DEFAULT_SETTINGS_SECTION;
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
