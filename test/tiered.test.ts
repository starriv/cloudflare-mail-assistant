import { describe, expect, it } from "vitest";
import { createClassifier } from "../src/classify/factory";
import { DEFAULT_INSTRUCTIONS } from "../src/classify/instructions";
import type { AiRunner } from "../src/classify/runtime";
import { TieredClassifier } from "../src/classify/tiered/classifier";
import { defaultEscalationPolicy, escalationReason } from "../src/classify/tiered/escalation";
import { mergeClassifications } from "../src/classify/tiered/merge";
import { classification, FakeClassifier, signals } from "./helpers";

const policy = defaultEscalationPolicy(0.8);
const input = {
  fromAddress: "a@b.com",
  fromName: null,
  subject: "s",
  date: null,
  body: "b",
  attachments: [],
  signals: signals(),
  detectedOtp: null,
};

describe("escalationReason", () => {
  it("置信度不足时升级", () => {
    expect(escalationReason(classification({ confidence: 0.6 }), policy)).toMatch(/60%/);
  });

  it("要隔离或要即时推送的类别一律复核", () => {
    for (const category of ["spam", "phishing", "action_required", "personal"] as const) {
      expect(
        escalationReason(classification({ category, confidence: 0.99 }), policy),
      ).not.toBeNull();
    }
    expect(
      escalationReason(classification({ importance: "high", confidence: 0.99 }), policy),
    ).not.toBeNull();
  });

  it("有把握的低风险邮件和验证码不升级", () => {
    for (const category of [
      "notification",
      "newsletter",
      "promotion",
      "transaction",
      "verification",
    ] as const) {
      expect(escalationReason(classification({ category, confidence: 0.9 }), policy)).toBeNull();
    }
  });
});

describe("mergeClassifications", () => {
  it("判断以复核层为准，事实以提取层为准", () => {
    const extracted = classification({
      category: "transaction",
      summary: "提取层摘要",
      keyInfo: { amount: "USD 42.00", deadline: "2026-12-10" },
    });
    const reviewed = classification({
      category: "action_required",
      importance: "high",
      summary: "复核层摘要",
      keyInfo: { amount: "USD 4200", deadline: "明天", verificationCode: "123456" },
    });
    const m = mergeClassifications(extracted, reviewed);
    expect(m).toMatchObject({
      category: "action_required",
      importance: "high",
      summary: "复核层摘要",
      keyInfo: { amount: "USD 42.00", deadline: "2026-12-10", verificationCode: "123456" },
    });
  });

  it("复核层没有要点时保留提取层的要点", () => {
    const m = mergeClassifications(
      classification({ keyPoints: ["a"] }),
      classification({ keyPoints: [] }),
    );
    expect(m.keyPoints).toEqual(["a"]);
  });
});

describe("TieredClassifier", () => {
  const extractor = (r: Parameters<typeof classification>[0] | Error) =>
    new FakeClassifier(r instanceof Error ? r : classification(r), "clairic");
  const reviewer = (r: Parameters<typeof classification>[0] | Error) =>
    new FakeClassifier(r instanceof Error ? r : classification(r), "llm");

  it("第一层有把握时不调用第二层", async () => {
    const llm = reviewer({ category: "promotion" });
    const t = new TieredClassifier(
      extractor({ category: "newsletter", confidence: 0.95 }),
      llm,
      policy,
    );
    const c = await t.classify(input);
    expect(c.category).toBe("newsletter");
    expect(llm.calls).toBe(0);
    expect(c.trace).toMatchObject({ resolvedBy: "clairic", escalation: null });
  });

  it("拿不准时升级并合并", async () => {
    const t = new TieredClassifier(
      extractor({ category: "notification", confidence: 0.5, keyInfo: { amount: "¥10" } }),
      reviewer({ category: "personal", summary: "朋友来信" }),
      policy,
    );
    const c = await t.classify(input);
    expect(c.category).toBe("personal");
    expect(c.keyInfo.amount).toBe("¥10");
    expect(c.trace?.resolvedBy).toBe("clairic+llm");
    expect(c.trace?.steps.map((s) => s.classifier)).toEqual(["clairic", "llm"]);
  });

  it("第二层失败时退回第一层结果，并记录原因", async () => {
    const t = new TieredClassifier(
      extractor({ category: "spam", confidence: 0.95 }),
      reviewer(new Error("llm down")),
      policy,
    );
    const c = await t.classify(input);
    expect(c.category).toBe("spam");
    expect(c.trace?.resolvedBy).toBe("clairic");
    expect(c.trace?.steps[1]).toMatchObject({ classifier: "llm", ok: false, error: "llm down" });
  });

  it("第一层失败时直接用第二层", async () => {
    const t = new TieredClassifier(
      extractor(new Error("clairic down")),
      reviewer({ category: "notification" }),
      policy,
    );
    const c = await t.classify(input);
    expect(c.category).toBe("notification");
    expect(c.trace?.resolvedBy).toBe("llm");
    expect(c.trace?.escalation).toBe("clairic 失败");
  });

  it("两层都失败时抛错，交给上游兜底转发", async () => {
    const t = new TieredClassifier(extractor(new Error("a")), reviewer(new Error("b")), policy);
    await expect(t.classify(input)).rejects.toThrow("b");
  });

  it("仅提取层成功或仅复核层成功时，验证码都不需要跟进", async () => {
    const otp = { category: "verification", needsFollowUp: true, confidence: 0.99 } as const;
    const llm = reviewer({ category: "personal" });
    const direct = await new TieredClassifier(extractor(otp), llm, policy).classify(input);
    expect(llm.calls).toBe(0);
    expect(direct.needsFollowUp).toBe(false);
    const fallback = await new TieredClassifier(
      extractor(new Error("down")),
      reviewer(otp),
      policy,
    ).classify(input);
    expect(fallback.needsFollowUp).toBe(false);
  });

  it("复核确定为 verification 时强制关闭 needsFollowUp", async () => {
    const t = new TieredClassifier(
      extractor({ category: "notification", confidence: 0.4, needsFollowUp: true }),
      reviewer({ category: "verification", needsFollowUp: true }),
      policy,
    );
    const c = await t.classify(input);
    expect(c.category).toBe("verification");
    expect(c.needsFollowUp).toBe(false);
  });
});

describe("createClassifier", () => {
  const ai: AiRunner = { run: async () => ({}) };
  const base = {
    llmModel: "l",
    clairicModel: "c",
    maxBodyChars: 1000,
    clairicMaxBodyChars: 500,
    gateway: null,
    escalation: defaultEscalationPolicy(0.8),
    instructions: DEFAULT_INSTRUCTIONS,
  };

  it("按模式组装", () => {
    expect(createClassifier(ai, { ...base, mode: "tiered" }).name).toBe("tiered(clairic>llm)");
    expect(createClassifier(ai, { ...base, mode: "llm" }).name).toBe("llm");
    expect(createClassifier(ai, { ...base, mode: "clairic" }).name).toBe("clairic");
  });

  it("分层模式端到端：Clairic 有把握时只调一次模型", async () => {
    const models: string[] = [];
    const runner: AiRunner = {
      async run(model) {
        models.push(model);
        return {
          answers: {
            category: { value: "newsletter", valid: true, confidence: 0.93 },
            importance: { value: "low", valid: true },
            summary: { value: "周报", valid: true },
          },
        };
      },
    };
    const c = await createClassifier(runner, { ...base, mode: "tiered" }).classify(input);
    expect(c.category).toBe("newsletter");
    expect(models).toEqual(["c"]);
  });
});
