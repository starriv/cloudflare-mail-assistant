import { defaultRules, type EnvDefaults } from "@server/policy/defaults";
import type { Rules, Settings } from "@server/policy/schema";
import { describe, expect, it } from "vitest";
import {
  applyRulesTabDefaults,
  applySectionDefaults,
  changedRuleTabs,
  DEFAULT_AI_TAB,
  DEFAULT_SETTINGS_SECTION,
  isPolicySection,
  needsRetentionConfirmation,
  parseAiTab,
  parseSettingsSection,
  rulesTabMatchesDefaults,
  sectionForError,
  sectionHasError,
  sectionIsDirty,
  sectionMatchesDefaults,
  tabForRulesError,
  updateSetting,
} from "./settings-sections";

const BASE_SETTINGS: Settings = {
  senderName: "邮件助手",
  classifierMode: "tiered",
  llmModel: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  clairicModel: "@cf/cloudflare/clairic",
  maxBodyChars: 6000,
  clairicMaxBodyChars: 2500,
  aiGatewayId: "",
  aiGatewayCollectLog: false,
  immediateDelivery: "summary",
  retentionDays: 30,
  telegramSummaries: true,
  telegramQuiet: false,
  glanceEnabled: true,
  glanceWindowHours: 24,
  glanceMaxMessages: 50,
};

describe("settings-sections helpers", () => {
  it("parses valid ?section= param and falls back to default", () => {
    expect(parseSettingsSection("")).toBe(DEFAULT_SETTINGS_SECTION);
    expect(parseSettingsSection("?section=unknown")).toBe(DEFAULT_SETTINGS_SECTION);
    expect(parseSettingsSection("?section=gateway")).toBe("ai");
    expect(parseSettingsSection("?section=ai")).toBe("ai");
    expect(parseSettingsSection("?section=outbound")).toBe("outbound");
    expect(parseSettingsSection("?foo=1&section=tokens")).toBe("tokens");
  });

  it("distinguishes policy-backed sections from local/token sections", () => {
    expect(isPolicySection("delivery")).toBe(true);
    expect(isPolicySection("outbound")).toBe(false);
    expect(isPolicySection("ai")).toBe(true);
    expect(isPolicySection("telegram")).toBe(true);
    expect(isPolicySection("system")).toBe(true);
    expect(isPolicySection("tokens")).toBe(false);
    expect(isPolicySection("preferences")).toBe(false);
  });

  it("locates the first section containing a validation error", () => {
    expect(sectionForError({})).toBeNull();
    expect(sectionHasError("ai", { llmModel: "invalid" })).toBe(true);
    expect(sectionHasError("delivery", { llmModel: "invalid" })).toBe(false);
    expect(sectionForError({ aiGatewayId: "invalid" })).toBe("ai");
    expect(sectionForError({ retentionDays: "too small", senderName: "required" })).toBe(
      "delivery",
    );
  });

  it("detects per-section dirty state accurately", () => {
    expect(sectionIsDirty("delivery", BASE_SETTINGS, BASE_SETTINGS)).toBe(false);
    const modified: Settings = { ...BASE_SETTINGS, aiGatewayId: "my-gw" };
    expect(sectionIsDirty("ai", modified, BASE_SETTINGS)).toBe(true);
    expect(sectionIsDirty("delivery", modified, BASE_SETTINGS)).toBe(false);
    expect(sectionIsDirty("tokens", modified, BASE_SETTINGS)).toBe(false);
  });

  it("resets only the target section defaults without overwriting other sections", () => {
    const customized: Settings = {
      ...BASE_SETTINGS,
      senderName: "Custom Sender",
      aiGatewayId: "gw-1",
      aiGatewayCollectLog: true,
      retentionDays: 90,
    };
    expect(sectionMatchesDefaults("ai", BASE_SETTINGS, BASE_SETTINGS)).toBe(true);
    expect(sectionMatchesDefaults("ai", customized, BASE_SETTINGS)).toBe(false);

    const resetAi = applySectionDefaults("ai", customized, BASE_SETTINGS);
    expect(resetAi.aiGatewayId).toBe("");
    expect(resetAi.aiGatewayCollectLog).toBe(false);
    expect(resetAi.senderName).toBe("Custom Sender");
    expect(resetAi.retentionDays).toBe(90);
    expect(sectionMatchesDefaults("ai", resetAi, BASE_SETTINGS)).toBe(true);

    expect(applySectionDefaults("tokens", customized, BASE_SETTINGS)).toBe(customized);
  });

  it("parses AI sub-tabs, maps rule errors, and resets individual rules sub-tabs", () => {
    expect(parseAiTab("")).toBe(DEFAULT_AI_TAB);
    expect(parseAiTab("?section=ai&tab=invalid")).toBe(DEFAULT_AI_TAB);
    expect(parseAiTab("?section=ai&tab=senders")).toBe("senders");
    expect(parseAiTab("?section=ai&tab=categories")).toBe("categories");
    expect(parseAiTab("?section=ai&tab=thresholds")).toBe("thresholds");

    expect(tabForRulesError({})).toBeNull();
    expect(tabForRulesError({ "senderRules.0.value": "invalid" })).toBe("senders");
    expect(tabForRulesError({ guidance: "too long" })).toBe("categories");
    expect(tabForRulesError({ "categories.spam.description": "required" })).toBe("categories");
    expect(tabForRulesError({ escalationConfidence: "invalid" })).toBe("thresholds");

    const envDefaults: EnvDefaults = {
      sender: { address: "assistant@example.com", name: "邮件助手" },
      classifierMode: "tiered",
      llmModel: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
      clairicModel: "@cf/cloudflare/clairic",
      maxBodyChars: 6000,
      clairicMaxBodyChars: 2500,
      aiGateway: null,
      immediateDelivery: "summary",
      retentionDays: 30,
      spamConfidenceThreshold: 0.8,
      escalationConfidence: 0.8,
    };
    const baseRules = defaultRules(envDefaults);
    const customized: Rules = {
      ...baseRules,
      senderRules: [
        {
          id: "rule001",
          enabled: true,
          match: "domain",
          value: "example.com",
          action: "trust",
          note: "",
        },
      ],
      guidance: "Custom guidance",
      escalationConfidence: 0.5,
    };

    expect(rulesTabMatchesDefaults("senders", customized, baseRules)).toBe(false);
    expect(rulesTabMatchesDefaults("categories", customized, baseRules)).toBe(false);
    expect(rulesTabMatchesDefaults("thresholds", customized, baseRules)).toBe(false);

    expect(changedRuleTabs(customized, baseRules)).toEqual(["senders", "categories", "thresholds"]);
    const resetSenders = applyRulesTabDefaults("senders", customized, baseRules);
    expect(rulesTabMatchesDefaults("senders", resetSenders, baseRules)).toBe(true);
    expect(changedRuleTabs(resetSenders, baseRules)).toEqual(["categories", "thresholds"]);
    expect(resetSenders.guidance).toBe("Custom guidance");
    expect(resetSenders.escalationConfidence).toBe(0.5);

    const resetCategories = applyRulesTabDefaults("categories", resetSenders, baseRules);
    expect(rulesTabMatchesDefaults("categories", resetCategories, baseRules)).toBe(true);
    expect(resetCategories.escalationConfidence).toBe(0.5);

    const resetThresholds = applyRulesTabDefaults("thresholds", resetCategories, baseRules);
    expect(rulesTabMatchesDefaults("thresholds", resetThresholds, baseRules)).toBe(true);
  });
});

it("only prompts when shortening the saved retention period", () => {
  for (const [days, prompt] of [
    [1, true],
    [29, true],
    [30, false],
    [3650, false],
  ] as const) {
    expect(
      needsRetentionConfirmation({ ...BASE_SETTINGS, retentionDays: days }, BASE_SETTINGS),
    ).toBe(prompt);
  }
});
it("clearing a gateway also clears the logging preference without changing the original draft", () => {
  const original = { ...BASE_SETTINGS, aiGatewayId: "my-gateway", aiGatewayCollectLog: true };
  const next = updateSetting(original, "aiGatewayId", "  ");
  expect(next.aiGatewayCollectLog).toBe(false);
  expect(updateSetting(next, "aiGatewayId", "next").aiGatewayCollectLog).toBe(false);
  expect(updateSetting(original, "senderName", "Name").aiGatewayCollectLog).toBe(true);
});
