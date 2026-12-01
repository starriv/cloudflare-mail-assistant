import { describe, expect, it } from "vitest";
import type { MessageRecord } from "../src/domain/types";
import { silentLogger } from "../src/lib/logger";
import { runDigest } from "../src/pipeline/run-digest";
import { renderDigestMail } from "../src/render/digest-mail";
import { FakeMailer, MemoryStore, testConfig } from "./helpers";

function rec(id: string, overrides: Partial<MessageRecord> = {}): MessageRecord {
  return {
    id,
    receivedAt: "2026-11-29T10:00:00.000Z",
    messageId: null,
    fromAddress: "news@shop.com",
    fromName: "Shop",
    toAddress: "me@mydomain.com",
    subject: `Subject ${id}`,
    category: "promotion",
    importance: "low",
    confidence: 0.9,
    summary: "黑五折扣。",
    keyInfo: {},
    action: "digest",
    decisionSource: "ai",
    decisionReason: "不紧急，收进日报",
    auth: { spf: "pass", dkim: "pass", dmarc: "pass", authservId: "mx.cloudflare.net" },
    classifierTrace: null,
    rawKey: null,
    digestedAt: null,
    settingsVersion: null,
    rulesVersion: null,
    senderRuleId: null,
    ...overrides,
  };
}

const now = () => new Date("2026-11-30T00:00:00Z");

describe("renderDigestMail", () => {
  it("按分类分组，隔离区单列，并转义 HTML", () => {
    const mail = renderDigestMail({
      records: [
        rec("1"),
        rec("2", { category: "action_required", subject: "<script>x</script>" }),
        rec("3", { action: "quarantine", category: null, decisionReason: "DMARC 校验失败" }),
        rec("4", { action: "forward" }),
      ],
      now: now(),
      config: testConfig(),
    });
    expect(mail.subject).toBe("邮件日报 2026年11月30日：2 封待看，1 封已隔离");
    expect(mail.text.indexOf("【待处理】")).toBeLessThan(mail.text.indexOf("【推广】"));
    expect(mail.text).toContain("原因：DMARC 校验失败");
    expect(mail.html).not.toContain("<script>x");
    expect(mail.html).toContain("&lt;script&gt;");
  });

  it("概览里统计升级复核的数量", () => {
    const trace = (escalation: string | null) => ({ resolvedBy: "x", escalation, steps: [] });
    const mail = renderDigestMail({
      records: [
        rec("1", { classifierTrace: trace(null) }),
        rec("2", { classifierTrace: trace("置信度不足") }),
        rec("3"),
      ],
      now: now(),
      config: testConfig(),
    });
    expect(mail.text).toContain("AI 分类 2 封，其中 1 封交给通用模型复核。");
  });

  it("卡片布局：概览计数、分类标签、收件箱预览文字", () => {
    const mail = renderDigestMail({
      records: [rec("1"), rec("2", { action: "quarantine", category: null })],
      now: now(),
      config: testConfig(),
    });
    expect(mail.html).toContain("mt-card");
    expect(mail.html).toMatch(/display:none[^>]*>1 封待看，1 封已隔离，0 封已即时推送</);
    expect(mail.html).toContain(">推广</span>");
    expect(mail.html).toContain(">已隔离</span>");
  });

  it("没有待看邮件时给出空状态", () => {
    const mail = renderDigestMail({
      records: [rec("q", { action: "quarantine", category: null })],
      now: now(),
      config: testConfig(),
    });
    expect(mail.html).toContain("今天没有需要补看的邮件。");
  });

  it("超出上限的条目只计数", () => {
    const records = Array.from({ length: 5 }, (_, i) => rec(String(i)));
    const mail = renderDigestMail({ records, now: now(), config: testConfig(), perGroupLimit: 2 });
    expect(mail.text).toContain("另有 3 封未列出");
  });
});

describe("runDigest", () => {
  it("发日报、标记已汇总、清理过期记录", async () => {
    const store = new MemoryStore();
    await store.save(rec("new"));
    await store.save(
      rec("old", {
        receivedAt: "2026-09-01T00:00:00.000Z",
        digestedAt: "2026-09-02T00:00:00.000Z",
      }),
    );
    const mailer = new FakeMailer();
    const res = await runDigest({
      config: testConfig(),
      mailer,
      channels: [],
      store,
      logger: silentLogger,
      now,
    });

    expect(res).toEqual({ sent: true, count: 1, purged: 1 });
    expect(mailer.sent).toHaveLength(1);
    expect(store.records.get("new")?.digestedAt).not.toBeNull();
    expect(store.records.has("old")).toBe(false);
  });

  it("只有即时推送记录时不发日报，但仍标记", async () => {
    const store = new MemoryStore();
    await store.save(rec("f", { action: "forward" }));
    const mailer = new FakeMailer();
    const res = await runDigest({
      config: testConfig(),
      mailer,
      channels: [],
      store,
      logger: silentLogger,
      now,
    });
    expect(res.sent).toBe(false);
    expect(mailer.sent).toHaveLength(0);
    expect(store.records.get("f")?.digestedAt).not.toBeNull();
  });

  it("发信失败时不标记，下次重试", async () => {
    const store = new MemoryStore();
    await store.save(rec("x"));
    const mailer = new FakeMailer();
    mailer.fail = true;
    await expect(
      runDigest({ config: testConfig(), mailer, channels: [], store, logger: silentLogger, now }),
    ).rejects.toThrow();
    expect(store.records.get("x")?.digestedAt).toBeNull();
  });

  it("超过单批上限时继续分批排空，防止大量 forward 记录挤占待看邮件", async () => {
    const store = new MemoryStore();
    for (let i = 0; i < 500; i++) {
      await store.save(
        rec(`f-${i}`, {
          action: "forward",
          receivedAt: `2026-11-29T01:00:${String(i % 60).padStart(2, "0")}.000Z`,
        }),
      );
    }
    await store.save(rec("d-after-500", { receivedAt: "2026-11-29T23:00:00.000Z" }));

    const mailer = new FakeMailer();
    const res = await runDigest({
      config: testConfig(),
      mailer,
      channels: [],
      store,
      logger: silentLogger,
      now,
    });

    expect(res.sent).toBe(true);
    expect(res.count).toBe(501);
    expect(mailer.sent).toHaveLength(1);
    expect(store.records.get("d-after-500")?.digestedAt).not.toBeNull();
  });
});
