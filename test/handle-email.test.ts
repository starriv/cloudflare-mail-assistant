import { describe, expect, it } from "vitest";
import { handleEmail } from "../src/pipeline/handle-email";
import {
  CF_AUTH,
  classification,
  eml,
  FakeClassifier,
  FakeInbound,
  MemoryStore,
  makeDeps,
  testConfig,
} from "./helpers";

describe("handleEmail", () => {
  it("重要邮件：发摘要邮件并附原文，不再转发原文", async () => {
    const deps = makeDeps({
      classifier: new FakeClassifier(
        classification({ category: "action_required", summary: "账单 12 月 5 日到期。" }),
      ),
    });
    const inbound = new FakeInbound(eml({ subject: "Your bill" }));
    const out = await handleEmail(inbound, deps);

    expect(out.delivery).toBe("summary");
    expect(inbound.forwarded).toHaveLength(0);
    const mail = deps.mailer.sent[0];
    const to = Array.isArray(mail?.to) ? mail.to[0] : mail?.to;
    expect(to?.address).toBe("me@example.com");
    expect(mail?.subject).toBe("[请求与提醒] Your bill");
    expect(mail?.replyTo?.address).toBe("alice@example.com");
    expect(mail?.attachments?.[0]?.filename).toBe("original.eml");
    expect(deps.store.records.get(out.id)?.action).toBe("forward");
  });

  it("验证码进主题", async () => {
    const deps = makeDeps({
      classifier: new FakeClassifier(
        classification({ category: "verification", keyInfo: { verificationCode: "482913" } }),
      ),
    });
    await handleEmail(new FakeInbound(eml({ subject: "Login code" })), deps);
    expect(deps.mailer.sent[0]?.subject).toBe("[验证码 482913] Login code");
  });

  it("forward 模式只转发原文，带分拣头", async () => {
    const deps = makeDeps({
      config: testConfig({ immediateDelivery: "forward" }),
      classifier: new FakeClassifier(classification({ importance: "high" })),
    });
    const inbound = new FakeInbound(eml());
    await handleEmail(inbound, deps);
    expect(deps.mailer.sent).toHaveLength(0);
    expect(inbound.forwarded[0]?.headers?.["X-Mail-Assistant-Category"]).toBe("notification");
  });

  it("both 模式：摘要不带附件，另转发原文", async () => {
    const deps = makeDeps({
      config: testConfig({ immediateDelivery: "both" }),
      classifier: new FakeClassifier(classification({ importance: "high" })),
    });
    const inbound = new FakeInbound(eml());
    const out = await handleEmail(inbound, deps);
    expect(out.delivery).toBe("summary+forwarded");
    expect(deps.mailer.sent[0]?.attachments).toBeUndefined();
    expect(inbound.forwarded).toHaveLength(1);
  });

  it("普通通知只入库普通收件，不打扰", async () => {
    const deps = makeDeps();
    const inbound = new FakeInbound(eml());
    const out = await handleEmail(inbound, deps);
    expect(out.delivery).toBe("stored");
    expect(inbound.forwarded).toHaveLength(0);
    expect(deps.mailer.sent).toHaveLength(0);
    const rec = deps.store.records.get(out.id);
    expect(rec?.action).toBe("inbox");
    expect(rec?.rawKey).toBe(`2026/11/30/${out.id}.eml`);
    expect(deps.archive.objects.has(rec?.rawKey ?? "")).toBe(true);
  });

  it("DMARC 失败直接隔离，不调用 AI", async () => {
    const classifier = new FakeClassifier(classification());
    const deps = makeDeps({ classifier });
    const out = await handleEmail(
      new FakeInbound(eml({ auth: CF_AUTH("fail", "fail", "fail") })),
      deps,
    );
    expect(out.decision).toMatchObject({ action: "quarantine", source: "rule" });
    expect(classifier.calls).toBe(0);
  });

  it("AI 失败时兜底转发原文", async () => {
    const deps = makeDeps({ classifier: new FakeClassifier(new Error("model down")) });
    const inbound = new FakeInbound(eml());
    const out = await handleEmail(inbound, deps);
    expect(out.decision.source).toBe("fallback");
    expect(inbound.forwarded).toHaveLength(1);
  });

  it("发摘要失败时兜底转发原文", async () => {
    const deps = makeDeps({
      classifier: new FakeClassifier(classification({ importance: "high" })),
    });
    deps.mailer.fail = true;
    const inbound = new FakeInbound(eml());
    const out = await handleEmail(inbound, deps);
    expect(out.delivery).toBe("forwarded");
    expect(inbound.forwarded).toHaveLength(1);
  });

  it("入库失败时兜底转发原文", async () => {
    const store = new MemoryStore();
    store.fail = true;
    const deps = makeDeps({ store });
    const inbound = new FakeInbound(eml());
    const out = await handleEmail(inbound, deps);
    expect(out.delivery).toBe("forwarded");
    expect(inbound.forwarded).toHaveLength(1);
  });

  it("原文过大时摘要不附原文，改为另转发", async () => {
    const deps = makeDeps({
      config: testConfig({ maxAttachBytes: 10 }),
      classifier: new FakeClassifier(classification({ importance: "high" })),
    });
    const inbound = new FakeInbound(eml());
    const out = await handleEmail(inbound, deps);
    expect(out.delivery).toBe("summary+forwarded");
  });

  it("转发也失败时向上抛错，让发件方重试", async () => {
    const deps = makeDeps({ classifier: new FakeClassifier(new Error("x")) });
    const inbound = new FakeInbound(eml());
    inbound.failForward = true;
    await expect(handleEmail(inbound, deps)).rejects.toThrow("forward failed");
  });

  it("把分层过程和参考日期带进流程，并写入记录", async () => {
    const trace = { resolvedBy: "clairic+llm", escalation: "类别 personal 需要复核", steps: [] };
    let seenReferenceDate: string | undefined;
    const deps = makeDeps({
      classifier: {
        name: "tiered",
        async classify(input) {
          seenReferenceDate = input.referenceDate;
          return classification({ trace });
        },
      },
      now: () => new Date("2026-11-30T20:00:00Z"),
    });
    const out = await handleEmail(new FakeInbound(eml()), deps);
    expect(seenReferenceDate).toBe("2026-12-01");
    expect(deps.store.records.get(out.id)?.classifierTrace).toEqual(trace);
  });

  it("邮件体积超过解析上限时跳过解析直接转发，并记录兜底流水", async () => {
    let readCalled = false;
    const raw = eml();
    const inbound: FakeInbound = Object.assign(new FakeInbound(raw), {
      readRaw: async () => {
        readCalled = true;
        return raw;
      },
    });
    const deps = makeDeps({ config: testConfig({ maxParseBytes: 10 }) });
    const out = await handleEmail(inbound, deps);

    expect(readCalled).toBe(false);
    expect(out.delivery).toBe("forwarded");
    expect(out.decision.source).toBe("fallback");
    expect(inbound.forwarded).toHaveLength(1);
    expect(deps.store.records.get(out.id)?.decisionSource).toBe("fallback");
  });

  it("原邮件带 Reply-To 时摘要邮件优先回复到 Reply-To", async () => {
    const deps = makeDeps({
      classifier: new FakeClassifier(classification({ importance: "high" })),
    });
    const inbound = new FakeInbound(
      eml({
        from: "noreply@service.com",
        headers: { "Reply-To": "support@service.com" },
      }),
    );
    await handleEmail(inbound, deps);
    expect(deps.mailer.sent[0]?.replyTo?.address).toBe("support@service.com");
  });

  it("multipart 邮件纯文本仅为短占位符时改取 HTML 正文，全引用邮件不清空正文", async () => {
    let seenBody = "";
    const deps = makeDeps({
      classifier: {
        name: "spy",
        async classify(input) {
          seenBody = input.body;
          return classification();
        },
      },
    });
    const raw = new TextEncoder().encode(
      [
        `Authentication-Results: ${CF_AUTH("pass", "pass", "pass")}`,
        "From: sender@example.com",
        "To: me@mydomain.com",
        "Subject: Alert",
        'Content-Type: multipart/alternative; boundary="b1"',
        "",
        "--b1",
        "Content-Type: text/plain; charset=utf-8",
        "",
        "View in HTML",
        "--b1",
        "Content-Type: text/html; charset=utf-8",
        "",
        "<p>Urgent phishing link inside rich HTML body that exceeds stub length easily.</p>",
        "--b1--",
      ].join("\r\n"),
    );
    await handleEmail(new FakeInbound(raw), deps);
    expect(seenBody).toContain("Urgent phishing link inside rich HTML body");
  });
});

it("分拣器即使返回自带处理记录的错误验证码结果，也关闭跟进标记", async () => {
  const deps = makeDeps({
    classifier: new FakeClassifier(
      classification({
        category: "verification",
        needsFollowUp: true,
        trace: { resolvedBy: "custom", escalation: null, steps: [] },
      }),
    ),
  });
  const outcome = await handleEmail(new FakeInbound(eml()), deps);
  expect(outcome.classification?.needsFollowUp).toBe(false);
  expect(outcome.decision.action).toBe("forward");
  expect(outcome.saved).toBe(true);
});

it("转发成功后记录和通知故障独立处理，未落库邮件不提供失效的详情地址", async () => {
  const store = new MemoryStore();
  store.fail = true;
  const ids: (string | null)[] = [];
  const deps = makeDeps({
    store,
    classifier: new FakeClassifier(classification({ importance: "high" })),
    channels: [
      {
        name: "faulty",
        accepts() {
          throw new Error("bad configuration");
        },
        async send() {},
      },
      {
        name: "second",
        accepts: () => true,
        async send(notice) {
          ids.push(notice.id);
        },
      },
    ],
  });
  const outcome = await handleEmail(new FakeInbound(eml()), deps);
  expect(outcome.saved).toBe(false);
  expect(ids).toEqual([null]);
  expect(deps.mailer.sent).toHaveLength(1);
});
