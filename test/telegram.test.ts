import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";
import type { TelegramStatusResponse } from "../src/dashboard/contract";
import { handleTelegramApi, type TelegramApiDeps } from "../src/dashboard/telegram-api";
import type { MessageRecord } from "../src/domain/types";
import { silentLogger } from "../src/lib/logger";
import { parseMail } from "../src/mail/parse";
import { broadcast, type NoticeChannel } from "../src/notify/channel";
import { createChannels } from "../src/notify/factory";
import { toDigestNotice, toSummaryNotice } from "../src/notify/notice";
import { type SendMessageParams, TelegramApi, TelegramError } from "../src/notify/telegram/api";
import { TelegramChannel } from "../src/notify/telegram/channel";
import {
  digestTemplate,
  hashtag,
  MAX_TEXT,
  summaryTemplate,
} from "../src/notify/telegram/templates";
import { handleEmail } from "../src/pipeline/handle-email";
import { runDigest } from "../src/pipeline/run-digest";
import { defaultSettings } from "../src/policy/defaults";
import {
  CF_AUTH,
  classification,
  eml,
  FakeInbound,
  FakeMailer,
  MemoryStore,
  makeDeps,
  signals,
  testConfig,
} from "./helpers";

const TOKEN = "123456789:AAH_fake-token-for-tests-0123456789abcdef";
const opts = { dashboardUrl: "https://assistant.example.com", quietNonUrgent: true };

async function notice(over: Parameters<typeof classification>[0] = {}, mailOpts = {}) {
  return toSummaryNotice({
    id: "msg-1",
    mail: await parseMail(eml({ subject: "Invoice <42>", ...mailOpts })),
    classification: classification(over),
    signals: signals(),
    envelopeTo: "me@mydomain.net",
    receivedAt: new Date("2026-11-30T10:10:00Z"),
    timeZone: "Asia/Shanghai",
  });
}

class RecordingApi {
  sent: SendMessageParams[] = [];
  fail: Error | null = null;
  async sendMessage(p: SendMessageParams) {
    if (this.fail) throw this.fail;
    this.sent.push(p);
    return {};
  }
  async getMe() {
    return { id: 1, username: "assistant_bot", first_name: "分拣" };
  }
  async recentChats() {
    return [{ id: 42, type: "private" as const, first_name: "Alice", username: "alice_user" }];
  }
}

describe("SummaryNotice", () => {
  it("验证码优先取 AI 提取的，标题以验证码开头", async () => {
    const n = await notice({ category: "verification", keyInfo: { verificationCode: "482913" } });
    expect(n.code).toBe("482913");
    expect(n.title).toBe("[验证码 482913] Invoice <42>");
    expect(n.urgent).toBe(true);
  });

  it("没有验证码时以分类开头；关键信息不含验证码", async () => {
    const n = await notice({ keyInfo: { amount: "¥3,200.00", trackingNumber: "SF1" } });
    expect(n.title).toBe("[通知] Invoice <42>");
    expect(n.facts).toEqual([
      { label: "金额", value: "¥3,200.00" },
      { label: "单号", value: "SF1" },
    ]);
    expect(n.urgent).toBe(false);
  });

  it("DMARC 未通过时提醒可能冒充", async () => {
    const n = toSummaryNotice({
      mail: await parseMail(eml()),
      classification: classification(),
      signals: signals({
        auth: { spf: "pass", dkim: "fail", dmarc: "fail", authservId: "mx.cloudflare.net" },
      }),
      envelopeTo: "i@x.com",
      receivedAt: new Date(),
      timeZone: "Asia/Shanghai",
    });
    expect(n.spoofWarning).toBe(true);
  });
});

describe("Telegram 摘要模板", () => {
  it("验证码在第一行并遮罩（不和 code 嵌套），用按钮复制；转义 HTML；摘要在引用块里", async () => {
    const n = await notice({
      category: "verification",
      summary: "登录验证码 <b>",
      keyInfo: { verificationCode: "482913", trackingNumber: "SF1" },
    });
    const m = summaryTemplate(opts).render(n);
    const lines = m.text.split("\n");
    expect(lines[0]).toBe("验证码 <tg-spoiler>482913</tg-spoiler>");
    expect(lines[1]).toBe("<b>Invoice &lt;42&gt;</b>");
    expect(m.text).toContain("<blockquote>登录验证码 &lt;b&gt;</blockquote>");
    expect(m.text).toContain("<b>单号</b> <code>SF1</code>");
    expect(m.buttons).toEqual([
      { text: "复制验证码", copy_text: { text: "482913" } },
      { text: "在看板中查看", url: "https://assistant.example.com/dashboard/messages?id=msg-1" },
    ]);
    expect(m.silent).toBe(false);
  });

  it("没有验证码时第一行是主题；详情折叠；末尾是可点的分类标签", async () => {
    const n = await notice({ importance: "high", keyPoints: ["要点一"] });
    const m = summaryTemplate(opts).render(n);
    expect(m.text.split("\n")[0]).toBe("<b>Invoice &lt;42&gt;</b>");
    expect(m.text).toMatch(/<blockquote expandable><b>要点<\/b>\n• 要点一/);
    expect(m.text).toContain("鉴权 SPF 通过 · DKIM 通过 · DMARC 通过");
    expect(m.text).toMatch(/#通知 #重要 · 2026\/11\/30 18:10$/);
  });

  it("不紧急的静音；关掉静音设置后都响铃；没有看板地址就不带看板按钮", async () => {
    const n = await notice();
    expect(summaryTemplate(opts).render(n).silent).toBe(true);
    expect(summaryTemplate({ ...opts, quietNonUrgent: false }).render(n).silent).toBe(false);
    expect(summaryTemplate({ ...opts, dashboardUrl: null }).render(n).buttons).toEqual([]);
  });

  it("超长内容收缩到 Telegram 上限以内", async () => {
    const n = await notice({
      summary: "长".repeat(5000),
      keyPoints: Array.from({ length: 5 }, () => "点".repeat(900)),
    });
    expect(summaryTemplate(opts).render(n).text.length).toBeLessThanOrEqual(MAX_TEXT);
  });

  it("DMARC 未通过时在摘要前提醒", async () => {
    const n = { ...(await notice()), spoofWarning: true };
    const text = summaryTemplate(opts).render(n).text;
    expect(text.indexOf("可能是冒充")).toBeLessThan(text.indexOf("<blockquote>"));
  });

  it("话题标签去掉不允许的字符", () => {
    expect(hashtag("Clairic + 复核")).toBe("#Clairic复核");
  });
});

function rec(id: string, over: Partial<MessageRecord> = {}): MessageRecord {
  return {
    id,
    receivedAt: "2026-11-30T10:00:00.000Z",
    messageId: null,
    fromAddress: "news@shop.com",
    fromName: "Shop",
    toAddress: "i@x.com",
    subject: `主题 ${id}`,
    category: "promotion",
    importance: "low",
    confidence: 0.9,
    summary: "黑五折扣",
    keyInfo: {},
    action: "digest",
    decisionSource: "ai",
    decisionReason: "不紧急，收进日报",
    auth: { spf: "pass", dkim: "pass", dmarc: "pass", authservId: null },
    classifierTrace: null,
    rawKey: null,
    digestedAt: null,
    settingsVersion: null,
    rulesVersion: null,
    senderRuleId: null,
    ...over,
  };
}

describe("Telegram 日报模板", () => {
  const now = new Date("2026-12-01T00:00:00Z");

  it("分组列出待看和隔离，带计数和看板按钮", () => {
    const n = toDigestNotice(
      [
        rec("1"),
        rec("2", { category: "transaction", subject: "<订单>" }),
        rec("3", { action: "quarantine", decisionReason: "AI 判为钓鱼" }),
        rec("4", { action: "forward" }),
      ],
      now,
      "Asia/Shanghai",
    );
    const m = digestTemplate(opts).render(n);
    expect(m.text).toContain("<b>邮件日报 · 2026年12月1日</b>");
    expect(m.text).toContain("待看 <b>2</b> · 隔离 <b>1</b> · 已即时推送 <b>1</b>");
    expect(m.text).toContain("&lt;订单&gt;");
    expect(m.text).toContain("原因：AI 判为钓鱼");
    expect(m.text.indexOf("<b>交易</b>")).toBeLessThan(m.text.indexOf("<b>推广</b>"));
    expect(m.text.endsWith("#日报")).toBe(true);
    expect(m.buttons).toEqual([
      { text: "打开看板", url: "https://assistant.example.com/dashboard/" },
      {
        text: "查看隔离区",
        url: "https://assistant.example.com/dashboard/messages?action=quarantine",
      },
    ]);
  });

  it("每组只直接展示前 3 封，其余折叠", () => {
    const items = Array.from({ length: 5 }, (_, i) => rec(String(i)));
    const m = digestTemplate(opts).render(toDigestNotice(items, now, "Asia/Shanghai"));
    expect(m.text).toContain("<blockquote expandable>另外 2 封");
  });

  it("条目太多时收缩到上限以内并说明剩余数量", () => {
    const many = Array.from({ length: 300 }, (_, i) =>
      rec(String(i), {
        summary: "摘".repeat(100),
        category: i % 2 ? "promotion" : "newsletter",
      }),
    );
    const m = digestTemplate(opts).render(toDigestNotice(many, now, "Asia/Shanghai"));
    expect(m.text.length).toBeLessThanOrEqual(MAX_TEXT);
    expect(m.text).toMatch(/另有 \d+ 封没有列出/);
  });
});

describe("TelegramApi", () => {
  it("错误信息不含令牌", async () => {
    const api = new TelegramApi(TOKEN, {
      fetch: async () =>
        Response.json({ ok: false, error_code: 401, description: "Unauthorized" }, { status: 401 }),
    });
    const err = await api.getMe().catch((e) => e);
    expect(err).toBeInstanceOf(TelegramError);
    expect(err.code).toBe(401);
    expect(String(err.message)).not.toContain(TOKEN);
  });

  it("429 时按 retry_after 等待后重试一次", async () => {
    let calls = 0;
    const waits: number[] = [];
    const api = new TelegramApi(TOKEN, {
      sleep: async (ms) => {
        waits.push(ms);
      },
      fetch: async () => {
        calls++;
        return calls === 1
          ? Response.json(
              {
                ok: false,
                error_code: 429,
                description: "Too Many",
                parameters: { retry_after: 2 },
              },
              { status: 429 },
            )
          : Response.json({ ok: true, result: { message_id: 1 } });
      },
    });
    await api.sendMessage({ chat_id: "1", text: "x", parse_mode: "HTML" });
    expect(calls).toBe(2);
    expect(waits).toEqual([2000]);
  });

  it("查找会话：去重，新的在前", async () => {
    const api = new TelegramApi(TOKEN, {
      fetch: async () =>
        Response.json({
          ok: true,
          result: [
            {
              update_id: 1,
              message: { chat: { id: 1, type: "private", first_name: "A" }, date: 1 },
            },
            { update_id: 2, message: { chat: { id: -5, type: "group", title: "家" }, date: 2 } },
            {
              update_id: 3,
              message: { chat: { id: 1, type: "private", first_name: "A" }, date: 3 },
            },
          ],
        }),
    });
    expect((await api.recentChats()).map((c) => c.id)).toEqual([1, -5]);
  });
});

describe("渠道", () => {
  it("按设置决定是否接受即时邮件和日报", async () => {
    const api = new RecordingApi();
    const ch = new TelegramChannel(api, {
      chatId: "42",
      summaries: true,
      digests: false,
      templates: { summary: summaryTemplate(opts), digest: digestTemplate(opts) },
    });
    const n = await notice();
    expect(ch.accepts(n)).toBe(true);
    expect(ch.accepts(toDigestNotice([], new Date(), "Asia/Shanghai"))).toBe(false);
    await ch.send(n);
    expect(api.sent[0]).toMatchObject({
      chat_id: "42",
      parse_mode: "HTML",
      disable_notification: true,
      link_preview_options: { is_disabled: true },
    });
  });

  it("一个渠道失败不影响其他渠道，也不抛错", async () => {
    const sent: string[] = [];
    const ok: NoticeChannel = {
      name: "ok",
      accepts: () => true,
      send: async () => {
        sent.push("ok");
      },
    };
    const bad: NoticeChannel = {
      name: "bad",
      accepts: () => true,
      send: async () => {
        throw new Error("boom");
      },
    };
    const res = await broadcast([bad, ok], await notice(), silentLogger);
    expect(sent).toEqual(["ok"]);
    expect(res).toEqual([
      { channel: "bad", ok: false, error: "boom" },
      { channel: "ok", ok: true },
    ]);
  });

  it("没有配置或开关都关时不装配 Telegram", () => {
    const s = defaultSettings(testConfig());
    expect(createChannels(testConfig(), { ...s, telegramSummaries: true })).toEqual([]);
    const tg = { telegram: { token: TOKEN, chatId: "42" }, dashboardUrl: null };
    expect(createChannels(tg, s)).toEqual([]);
    expect(createChannels(tg, { ...s, telegramSummaries: true })).toHaveLength(1);
  });
});

describe("流程接入", () => {
  function recordingChannel() {
    const notices: string[] = [];
    const ch: NoticeChannel = {
      name: "rec",
      accepts: () => true,
      send: async (n) => {
        notices.push(n.kind === "summary" ? n.title : n.title);
      },
    };
    return { ch, notices };
  }

  it("即时推送的邮件同步到附加渠道；渠道失败不影响邮件投递", async () => {
    const { ch, notices } = recordingChannel();
    const deps = makeDeps({
      classifier: { name: "fake", classify: async () => classification({ category: "personal" }) },
      channels: [ch],
    });
    const out = await handleEmail(new FakeInbound(eml({ subject: "Hi" })), deps);
    expect(out.decision.action).toBe("forward");
    expect(deps.mailer.sent).toHaveLength(1);
    expect(notices).toEqual(["[个人] Hi"]);

    const broken: NoticeChannel = {
      name: "bad",
      accepts: () => true,
      send: async () => {
        throw new Error("telegram down");
      },
    };
    const deps2 = makeDeps({
      classifier: { name: "fake", classify: async () => classification({ category: "personal" }) },
      channels: [broken],
    });
    await handleEmail(new FakeInbound(eml()), deps2);
    expect(deps2.mailer.sent).toHaveLength(1);
  });

  it("收进日报和被规则隔离的邮件不推送", async () => {
    const { ch, notices } = recordingChannel();
    await handleEmail(new FakeInbound(eml()), makeDeps({ channels: [ch] }));
    await handleEmail(
      new FakeInbound(eml({ auth: CF_AUTH("fail", "fail", "fail") })),
      makeDeps({ channels: [ch] }),
    );
    expect(notices).toEqual([]);
  });

  it("日报发出后同步一份", async () => {
    const { ch, notices } = recordingChannel();
    const store = new MemoryStore();
    await store.save(rec("1"));
    await runDigest({
      config: testConfig(),
      mailer: new FakeMailer(),
      channels: [ch],
      store,
      logger: silentLogger,
      now: () => new Date("2026-12-01T00:00:00Z"),
    });
    expect(notices).toEqual(["邮件日报 2026年12月1日：1 封待看，0 封已隔离"]);
  });
});

describe("Telegram 配置", () => {
  const base = {
    DESTINATION_ADDRESS: "me@x.com",
    SENDER_ADDRESS: "t@x.com",
  };

  it("令牌和会话都正确时启用；配置错误只关闭 Telegram，不影响其他配置", () => {
    expect(
      loadConfig({ ...base, TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: "-1001234" }).telegram,
    ).toEqual({ token: TOKEN, chatId: "-1001234" });
    const bad = loadConfig({ ...base, TELEGRAM_BOT_TOKEN: "nope", TELEGRAM_CHAT_ID: "42" });
    expect(bad.telegram).toBeNull();
    expect(bad.telegramIssue).toContain("格式错误");
    expect(bad.telegramIssue).not.toContain("nope");
    expect(loadConfig({ ...base, TELEGRAM_BOT_TOKEN: TOKEN }).telegramIssue).toContain(
      "TELEGRAM_CHAT_ID",
    );
    expect(loadConfig(base).telegramIssue).toBeNull();
  });

  it("看板地址只接受 https，只保留 origin", () => {
    expect(
      loadConfig({ ...base, DASHBOARD_URL: "https://a.example.com/dashboard/" }).dashboardUrl,
    ).toBe("https://a.example.com");
    expect(loadConfig({ ...base, DASHBOARD_URL: "http://a.example.com" }).dashboardUrl).toBeNull();
  });
});

const get = () => new Request("https://x/dashboard/api/telegram");
const post = (body: unknown) =>
  new Request("https://x/dashboard/api/telegram/test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

describe("Telegram 看板接口", () => {
  function deps(over: Partial<TelegramApiDeps> = {}) {
    const api = new RecordingApi();
    const d: TelegramApiDeps = {
      config: {
        ...testConfig(),
        telegram: { token: TOKEN, chatId: "42" },
        telegramIssue: null,
        dashboardUrl: "https://assistant.example.com",
      },
      token: TOKEN,
      api: () => api,
      settings: async () => defaultSettings(testConfig()),
      logger: silentLogger,
      now: () => new Date("2026-12-01T00:00:00Z"),
      ...over,
    };
    return { d, api };
  }

  it("状态：返回机器人信息和会话 id，不返回令牌", async () => {
    const { d } = deps();
    const res = await handleTelegramApi("GET", "/telegram", get(), d);
    const body = (await res?.json()) as TelegramStatusResponse;
    expect(body).toMatchObject({
      tokenSet: true,
      chatId: "42",
      bot: { username: "assistant_bot" },
    });
    expect(JSON.stringify(body)).not.toContain(TOKEN);
  });

  it("试发：按当前静音设置发到配置的会话", async () => {
    const { d, api } = deps();
    const res = await handleTelegramApi("POST", "/telegram/test", post({}), d);
    expect(res?.status).toBe(200);
    expect(api.sent[0]?.chat_id).toBe("42");
    expect(api.sent[0]?.text).toContain("测试消息");
    expect(api.sent[0]?.reply_markup?.inline_keyboard[0]?.[0]).toEqual({
      text: "复制验证码",
      copy_text: { text: "482913" },
    });
  });

  it("试发日报样例", async () => {
    const { d, api } = deps();
    const res = await handleTelegramApi("POST", "/telegram/test", post({ kind: "digest" }), d);
    expect(res?.status).toBe(200);
    expect(api.sent[0]?.text).toContain("<b>邮件日报 · ");
    expect(api.sent[0]?.text).toContain("<blockquote expandable>另外 1 封");
  });

  it("试发失败时说明原因", async () => {
    const { d, api } = deps();
    api.fail = new TelegramError(
      "Telegram sendMessage 失败（400）：Bad Request: chat not found",
      400,
    );
    const res = await handleTelegramApi("POST", "/telegram/test", post({}), d);
    expect(res?.status).toBe(502);
    const body = (await res?.json()) as { error: string } | undefined;
    expect(body?.error).toContain("会话不存在");
  });

  it("查找会话；没有令牌时说明原因", async () => {
    const { d } = deps();
    const res = await handleTelegramApi("GET", "/telegram/chats", get(), d);
    expect(await res?.json()).toEqual({
      items: [{ id: "42", type: "private", label: "Alice（@alice_user）" }],
    });
    const none = await handleTelegramApi("GET", "/telegram/chats", get(), deps({ token: null }).d);
    expect(none?.status).toBe(409);
  });
});
