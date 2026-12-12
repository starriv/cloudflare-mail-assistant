import { describe, expect, it } from "vitest";
import { buildClairicFields } from "../src/classify/clairic/fields";
import { instructionsFrom } from "../src/classify/instructions";
import { buildSystemPrompt } from "../src/classify/llm/prompt";
import { escalationPolicyFrom } from "../src/classify/tiered/escalation";
import type { AccessVerifier } from "../src/dashboard/access";
import type {
  ConflictBody,
  RulesResponse,
  SaveResponse,
  SettingsResponse,
  TestRunResponse,
  ValidationBody,
} from "../src/dashboard/contract";
import type { PolicyApiDeps } from "../src/dashboard/policy-api";
import type { DashboardRepository } from "../src/dashboard/repository";
import { type DashboardDeps, handleDashboard } from "../src/dashboard/router";
import { silentLogger } from "../src/lib/logger";
import { parseMail } from "../src/mail/parse";
import { aiDecision, ruleDecision } from "../src/pipeline/decide";
import { evaluate } from "../src/pipeline/evaluate";
import { describeRule, firstMatch } from "../src/policy/match";
import { applySettings, loadPolicy } from "../src/policy/policy";
import { type PolicyKind, RulesSchema, SettingsSchema } from "../src/policy/schema";
import type { PolicyMeta, PolicyStore, StoredPolicy } from "../src/policy/store";
import {
  classification,
  eml,
  FakeClassifier,
  senderRule,
  signals,
  testConfig,
  testRules,
} from "./helpers";

class MemoryPolicyStore implements PolicyStore {
  rows = new Map<PolicyKind, StoredPolicy>();
  fail = false;

  async get(kind: PolicyKind): Promise<StoredPolicy | null> {
    if (this.fail) throw new Error("d1 down");
    return this.rows.get(kind) ?? null;
  }

  async put(
    kind: PolicyKind,
    data: unknown,
    meta: PolicyMeta,
    expectedUpdatedAt: string | null,
  ): Promise<boolean> {
    if (this.fail) throw new Error("d1 down");
    if ((this.rows.get(kind)?.updatedAt ?? null) !== expectedUpdatedAt) return false;
    this.rows.set(kind, { data, ...meta });
    return true;
  }
}

describe("规则 schema", () => {
  it("默认规则和默认设置都能通过校验", () => {
    expect(RulesSchema.safeParse(testRules()).success).toBe(true);
    expect(SettingsSchema.safeParse(applySettingsDefaults()).success).toBe(true);
  });

  it("按主题匹配不能设为信任", () => {
    const r = RulesSchema.safeParse(
      testRules({
        senderRules: [senderRule({ match: "subject", value: "发票", action: "trust" })],
      }),
    );
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(["senderRules", 0, "action"]);
  });

  it("地址和域名格式要对", () => {
    const bad = (value: string, match: "address" | "domain") =>
      RulesSchema.safeParse(testRules({ senderRules: [senderRule({ match, value })] })).success;
    expect(bad("github.com", "domain")).toBe(true);
    expect(bad("@github.com", "domain")).toBe(false);
    expect(bad("boss@corp.com", "address")).toBe(true);
    expect(bad("corp.com", "address")).toBe(false);
  });
});

function applySettingsDefaults() {
  const c = testConfig();
  return {
    senderName: c.sender.name,
    classifierMode: c.classifierMode,
    llmModel: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    clairicModel: "@cf/cloudflare/clairic",
    maxBodyChars: c.maxBodyChars,
    clairicMaxBodyChars: c.clairicMaxBodyChars,
    aiGatewayId: "",
    aiGatewayCollectLog: false,
    immediateDelivery: c.immediateDelivery,
    retentionDays: c.retentionDays,
    telegramSummaries: false,
    telegramQuiet: true,
    glanceEnabled: true,
    glanceWindowHours: 24,
    glanceMaxMessages: 50,
  };
}

describe("发件人规则匹配", () => {
  const target = {
    address: "a@mail.github.com",
    envelopeFrom: "bounce@x.io",
    subject: "【发票】十一月",
  };

  it("按顺序取第一条启用且命中的规则", () => {
    const rules = [
      senderRule({ id: "off00001", enabled: false, value: "github.com", action: "quarantine" }),
      senderRule({ id: "sub00001", match: "subject", value: "发票", action: "inbox" }),
      senderRule({ id: "dom00001", value: "github.com", action: "trust" }),
    ];
    expect(firstMatch(rules, target)?.id).toBe("sub00001");
  });

  it("域名包含子域名；隔离规则也看信封发件人", () => {
    expect(firstMatch([senderRule({ value: "github.com" })], target)).not.toBeNull();
    expect(firstMatch([senderRule({ value: "hub.com" })], target)).toBeNull();
    expect(firstMatch([senderRule({ value: "x.io", action: "quarantine" })], target)?.action).toBe(
      "quarantine",
    );
    expect(firstMatch([senderRule({ value: "x.io", action: "trust" })], target)).toBeNull();
  });

  it("规则描述", () => {
    expect(describeRule({ match: "domain", value: "github.com" })).toBe("发件域名是 github.com");
    expect(describeRule({ match: "subject", value: "发票" })).toBe("主题包含「发票」");
  });
});

describe("按规则分流", () => {
  it("默认规则保持原来的行为", () => {
    const r = testRules();
    const d = (over: Parameters<typeof classification>[0]) =>
      aiDecision(classification(over), signals(), r, null).action;
    expect(d({ category: "spam", confidence: 0.95 })).toBe("quarantine");
    expect(d({ category: "spam", confidence: 0.5 })).toBe("inbox");
    expect(d({ category: "personal" })).toBe("forward");
    expect(d({ category: "promotion" })).toBe("inbox");
    expect(d({ category: "promotion", importance: "high" })).toBe("forward");
  });

  it("改了类别的处理方式就按新的来", () => {
    const r = testRules();
    r.categories.newsletter.action = "forward";
    r.categories.promotion.action = "quarantine";
    expect(aiDecision(classification({ category: "newsletter" }), signals(), r, null).action).toBe(
      "forward",
    );
    expect(
      aiDecision(classification({ category: "promotion", confidence: 0.9 }), signals(), r, null)
        .action,
    ).toBe("quarantine");
  });

  it("可以关掉「重要度高一律推送」", () => {
    const r = testRules({ forwardHighImportance: false });
    expect(
      aiDecision(classification({ category: "promotion", importance: "high" }), signals(), r, null)
        .action,
    ).toBe("inbox");
  });

  it("发件人规则：普通收件优先于 AI 的类别，信任的发件人不隔离", () => {
    const r = testRules();
    const inboxRule = { id: "r1", action: "inbox" as const, label: "发件域名是 github.com" };
    const d1 = aiDecision(
      classification({ category: "personal" }),
      signals({ senderRule: inboxRule }),
      r,
      null,
    );
    expect(d1).toMatchObject({ action: "inbox", source: "rule" });
    expect(d1.reason).toContain("github.com");

    const trustRule = { id: "r2", action: "trust" as const, label: "发件人是 boss@corp.com" };
    const d2 = aiDecision(
      classification({ category: "spam", confidence: 0.99 }),
      signals({ allowlisted: true, senderRule: trustRule }),
      r,
      null,
    );
    expect(d2.action).toBe("forward");
  });

  it("隔离规则写进原因", () => {
    const d = ruleDecision(
      signals({
        blocklisted: true,
        senderRule: { id: "r3", action: "quarantine", label: "主题包含「中奖」" },
      }),
    );
    expect(d?.reason).toBe("发件人规则：主题包含「中奖」");
  });
});

describe("AI 指令", () => {
  it("类别说明和补充说明进入两个模型的提示词", () => {
    const r = testRules({ guidance: "银行月度账单算交易\n招聘网站推荐算推广 <b>" });
    r.categories.promotion.description = "营销、优惠、招聘推荐";
    const instr = instructionsFrom(r);
    const prompt = buildSystemPrompt(instr);
    expect(prompt).toContain("- promotion：营销、优惠、招聘推荐");
    expect(prompt).toContain("- 银行月度账单算交易");
    expect(prompt).not.toContain("<b>");
    expect(prompt.indexOf("安全规则")).toBeLessThan(prompt.indexOf("银行月度账单"));

    const fields = buildClairicFields(instr);
    expect(fields.category.instructions).toContain("promotion=营销、优惠、招聘推荐");
    expect(fields.category.instructions).toContain("用户补充：银行月度账单算交易");
    expect(fields.summary.instructions).not.toContain("用户补充");
  });

  it("没有补充说明时提示词不变", () => {
    expect(buildSystemPrompt(instructionsFrom(testRules()))).not.toContain("用户的补充说明");
  });

  it("复核策略来自规则", () => {
    const r = testRules({ escalationConfidence: 0.6, reviewHighImportance: false });
    r.categories.personal.review = false;
    const p = escalationPolicyFrom(r);
    expect(p.minConfidence).toBe(0.6);
    expect(p.reviewHighImportance).toBe(false);
    expect(p.reviewCategories).toEqual(["action_required", "spam", "phishing"]);
  });
});

describe("loadPolicy", () => {
  it("没有保存过时用默认值", async () => {
    const p = await loadPolicy(new MemoryPolicyStore(), testConfig(), silentLogger);
    expect(p.rules.senderRules).toEqual([]);
    expect(p.rules.categories.spam.action).toBe("quarantine");
  });

  it("读取已保存的有效配置", async () => {
    const store = new MemoryPolicyStore();
    await store.put("rules", testRules({ guidance: "自定义提示" }), meta(), null);
    const p = await loadPolicy(store, testConfig(), silentLogger);
    expect(p.rules.guidance).toBe("自定义提示");
  });

  it("旧版配置缺少新字段或分类项时用默认值补齐，不丢弃已有规则", async () => {
    const store = new MemoryPolicyStore();
    const { retentionDays: _dropped, ...partialSettings } = applySettingsDefaults();
    await store.put("settings", { ...partialSettings, senderName: "自定义助手" }, meta(), null);

    const fullRules = testRules({ guidance: "保留这条提示" });
    const { newsletter: _missingCat, ...partialCategories } = fullRules.categories;
    await store.put("rules", { ...fullRules, categories: partialCategories }, meta(), null);

    const p = await loadPolicy(store, testConfig(), silentLogger);
    expect(p.settings.senderName).toBe("自定义助手");
    expect(p.settings.retentionDays).toBe(30);
    expect(p.rules.guidance).toBe("保留这条提示");
    expect(p.rules.categories.newsletter.action).toBe("inbox");
  });

  it("数据损坏或 D1 不可用时退回默认值，不影响收信", async () => {
    const store = new MemoryPolicyStore();
    await store.put("rules", { categories: "坏数据" }, meta(), null);
    const p = await loadPolicy(store, testConfig(), silentLogger);
    expect(p.rules.categories.spam.action).toBe("quarantine");

    store.fail = true;
    const q = await loadPolicy(store, testConfig(), silentLogger);
    expect(q.settings.retentionDays).toBe(30);
    expect(q.settings.glanceEnabled).toBe(false);
  });

  it("设置叠加到基础配置上，地址等只读项不变", () => {
    const c = applySettings(testConfig(), {
      ...applySettingsDefaults(),
      senderName: "助手",
      aiGatewayId: "gw",
      aiGatewayCollectLog: true,
      retentionDays: 7,
    });
    expect(c.sender).toEqual({ address: "assistant@mydomain.com", name: "助手" });
    expect(c.destination).toBe("me@example.com");
    expect(c.aiGateway).toEqual({ id: "gw", collectLog: true });
    expect(c.retentionDays).toBe(7);
  });
});

function meta(): PolicyMeta {
  return { updatedBy: "me@x.com", updatedAt: "2026-11-30T00:00:00Z" };
}

const ORIGIN = "https://mail-assistant.example";
const record = {
  id: "3fc949cd-7867-4880-b087-c59cf99abf12",
  receivedAt: "2026-11-30T08:54:00.000Z",
  messageId: null,
  fromAddress: "alice@example.com",
  fromName: "Alice",
  toAddress: "me@mydomain.com",
  subject: "Hello",
  category: "notification" as const,
  importance: "normal" as const,
  confidence: 0.9,
  summary: "摘要",
  keyInfo: {},
  action: "inbox" as const,
  decisionSource: "ai" as const,
  decisionReason: "归入普通收件",
  auth: { spf: "pass", dkim: "pass", dmarc: "pass", authservId: "mx.cloudflare.net" } as const,
  classifierTrace: null,
  senderRuleId: null,
  rawKey: "2026/11/30/x.eml",
};

function apiDeps(store = new MemoryPolicyStore(), raw: Uint8Array | null = eml()) {
  const access: AccessVerifier = {
    async verify() {
      return { email: "me@x.com", sub: "1" };
    },
  };
  const repo = {
    async ruleHits() {
      return { rule0001: 3 };
    },
    async get(id: string) {
      return id === record.id ? record : null;
    },
  } as unknown as DashboardRepository;
  const policy: PolicyApiDeps = {
    store,
    env: testConfig(),
    readonly: {
      destination: "me@example.com",
      senderAddress: "assistant@mydomain.com",
      timezone: "Asia/Shanghai",
      trustedAuthservSuffix: "cloudflare.net",
      accessTeamDomain: "https://t.cloudflareaccess.com",
    },
    repo,
    tester: {
      repo,
      readRaw: async () => raw,
      makeClassifier: async () =>
        new FakeClassifier(classification({ category: "newsletter", confidence: 0.92 }), "llm"),
      config: testConfig(),
      logger: silentLogger,
      now: () => new Date("2026-11-30T12:00:00Z"),
    },
    logger: silentLogger,
    now: () => new Date("2026-11-30T12:00:00Z"),
  };
  const deps: DashboardDeps = {
    access,
    repo,
    raw: { get: async () => null },
    assets: { fetch: async () => new Response("") },
    policy,
    timezone: "Asia/Shanghai",
    logger: silentLogger,
    now: () => new Date("2026-11-30T12:00:00Z"),
  };
  return { deps, store };
}

async function call(deps: DashboardDeps, method: string, path: string, body?: unknown) {
  const res = await handleDashboard(
    new Request(`${ORIGIN}/dashboard/api${path}`, {
      method,
      headers: body === undefined ? {} : { origin: ORIGIN, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    deps,
  );
  if (!res) throw new Error("no response");
  return { status: res.status, body: (await res.json()) as unknown };
}

describe("设置与规则接口", () => {
  it("读取：未保存过时返回默认值、只读项和命中次数", async () => {
    const { deps } = apiDeps();
    const s = (await call(deps, "GET", "/settings")).body as SettingsResponse;
    expect(s.meta).toBeNull();
    expect(s.readonly.destination).toBe("me@example.com");
    const r = (await call(deps, "GET", "/rules")).body as RulesResponse;
    expect(r.hits).toEqual({ rule0001: 3 });
    expect(r.data.categories.spam.action).toBe("quarantine");
  });

  it("保存覆盖当前配置并记录更新人与时间", async () => {
    const { deps } = apiDeps();
    const first = await call(deps, "PUT", "/rules", {
      data: testRules({ guidance: "第一版" }),
      baseUpdatedAt: null,
    });
    expect(first.status).toBe(200);
    const firstMeta = (first.body as SaveResponse).meta;
    expect(firstMeta).toEqual({
      updatedBy: "me@x.com",
      updatedAt: "2026-11-30T12:00:00.000Z",
    });

    if (deps.policy) deps.policy.now = () => new Date("2026-11-30T12:05:00Z");
    const second = await call(deps, "PUT", "/rules", {
      data: testRules({ guidance: "第二版" }),
      baseUpdatedAt: firstMeta.updatedAt,
    });
    expect(second.status).toBe(200);

    const current = (await call(deps, "GET", "/rules")).body as RulesResponse;
    expect(current.data.guidance).toBe("第二版");
    expect(current.meta?.updatedBy).toBe("me@x.com");
  });

  it("编辑期间有人先保存时返回 409，不覆盖对方的修改", async () => {
    const { deps } = apiDeps();
    const a = await call(deps, "PUT", "/rules", {
      data: testRules({ guidance: "A 的修改" }),
      baseUpdatedAt: null,
    });
    expect(a.status).toBe(200);

    const b = await call(deps, "PUT", "/rules", {
      data: testRules({ guidance: "B 的修改" }),
      baseUpdatedAt: null,
    });
    expect(b.status).toBe(409);
    expect((b.body as ConflictBody).latest).toEqual((a.body as SaveResponse).meta);

    const stale = await call(deps, "PUT", "/rules", {
      data: testRules({ guidance: "B 的修改" }),
      baseUpdatedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(stale.status).toBe(409);

    const current = (await call(deps, "GET", "/rules")).body as RulesResponse;
    expect(current.data.guidance).toBe("A 的修改");
  });

  it("缺少 baseUpdatedAt 返回 400", async () => {
    const { deps } = apiDeps();
    const res = await call(deps, "PUT", "/rules", { data: testRules() });
    expect(res.status).toBe(400);
  });

  it("校验失败返回字段路径", async () => {
    const { deps } = apiDeps();
    const res = await call(deps, "PUT", "/settings", {
      data: { ...applySettingsDefaults(), retentionDays: 0 },
      baseUpdatedAt: null,
    });
    expect(res.status).toBe(422);
    expect((res.body as ValidationBody).issues).toEqual([
      { path: "retentionDays", message: "至少 1 天" },
    ]);
  });

  it("写请求要求 JSON 和同源", async () => {
    const { deps } = apiDeps();
    const notJson = await handleDashboard(
      new Request(`${ORIGIN}/dashboard/api/rules`, {
        method: "PUT",
        headers: { origin: ORIGIN, "content-type": "text/plain" },
        body: "{}",
      }),
      deps,
    );
    expect(notJson?.status).toBe(415);
    const cross = await handleDashboard(
      new Request(`${ORIGIN}/dashboard/api/rules`, {
        method: "PUT",
        headers: { origin: "https://evil.example", "content-type": "application/json" },
        body: "{}",
      }),
      deps,
    );
    expect(cross?.status).toBe(403);
  });

  it("试跑用草稿规则重跑归档邮件，不改原记录", async () => {
    const { deps } = apiDeps();
    const rules = testRules();
    rules.categories.newsletter.action = "forward";
    const res = await call(deps, "POST", "/rules/test", { messageId: record.id, rules });
    expect(res.status).toBe(200);
    const body = res.body as TestRunResponse;
    expect(body.before).toMatchObject({ action: "inbox", category: "notification" });
    expect(body.after).toMatchObject({
      action: "forward",
      category: "newsletter",
      reason: "这类邮件设为重点邮件",
    });
  });

  it("试跑：发件人规则命中时显示命中的规则", async () => {
    const { deps } = apiDeps();
    const rules = testRules({
      senderRules: [senderRule({ id: "spam0001", value: "example.com", action: "quarantine" })],
    });
    const body = (await call(deps, "POST", "/rules/test", { messageId: record.id, rules }))
      .body as TestRunResponse;
    expect(body.after.action).toBe("quarantine");
    expect(body.after.senderRule?.id).toBe("spam0001");
    expect(body.after.category).toBeNull();
  });

  it("试跑：归档邮件带不同信封发件人时，隔离规则按信封发件人命中", async () => {
    const { deps } = apiDeps(
      new MemoryPolicyStore(),
      eml({
        from: "service@legit.com",
        headers: { "Return-Path": "<bounce@spammer.xyz>" },
      }),
    );
    const rules = testRules({
      senderRules: [senderRule({ id: "envblk01", value: "spammer.xyz", action: "quarantine" })],
    });
    const body = (await call(deps, "POST", "/rules/test", { messageId: record.id, rules }))
      .body as TestRunResponse;
    expect(body.after.action).toBe("quarantine");
    expect(body.after.senderRule?.id).toBe("envblk01");
  });

  it("试跑：没有原文时说明原因", async () => {
    const { deps } = apiDeps(new MemoryPolicyStore(), null);
    const res = await call(deps, "POST", "/rules/test", {
      messageId: record.id,
      rules: testRules(),
    });
    expect(res.status).toBe(422);
  });
});

describe("evaluate", () => {
  it("和正式处理同一段逻辑：信任规则 + DMARC 通过 → 推送", async () => {
    const mail = await parseMail(eml());
    const out = await evaluate(mail, "alice@example.com", {
      config: testConfig(),
      rules: testRules({ senderRules: [senderRule({ value: "example.com", action: "trust" })] }),
      classifier: new FakeClassifier(classification({ category: "promotion" })),
      requestId: "t",
      receivedAt: new Date("2026-11-30T00:00:00Z"),
      logger: silentLogger,
    });
    expect(out.decision.action).toBe("forward");
    expect(out.signals.allowlisted).toBe(true);
  });

  it("单模型分类没有 trace 时补上，处理路径记为模型名", async () => {
    const mail = await parseMail(eml());
    const out = await evaluate(mail, "alice@example.com", {
      config: testConfig(),
      rules: testRules(),
      classifier: new FakeClassifier(
        classification({ category: "newsletter", confidence: 0.8 }),
        "llm",
      ),
      requestId: "t",
      receivedAt: new Date("2026-11-30T00:00:00Z"),
      logger: silentLogger,
    });
    expect(out.decision.source).toBe("ai");
    expect(out.classification?.trace).toEqual({
      resolvedBy: "llm",
      escalation: null,
      steps: [{ classifier: "llm", ok: true, category: "newsletter", confidence: 0.8 }],
    });
  });
});
