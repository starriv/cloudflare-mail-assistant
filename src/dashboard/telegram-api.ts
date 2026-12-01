import type { Config } from "../config";
import type { MessageRecord } from "../domain/types";
import type { Logger } from "../lib/logger";
import { telegramChannel } from "../notify/factory";
import { type DigestNotice, type SummaryNotice, toDigestNotice } from "../notify/notice";
import { chatLabel, type TelegramApi, TelegramError } from "../notify/telegram/api";
import type { Settings } from "../policy/schema";
import { formatTime } from "../render/format";
import type {
  ApiErrorBody,
  TelegramChatsResponse,
  TelegramStatusResponse,
  TelegramTestResponse,
} from "./contract";
import { json, readJson } from "./http";

export interface TelegramApiDeps {
  config: Pick<Config, "telegram" | "telegramIssue" | "dashboardUrl" | "sender" | "timezone">;
  token: string | null;
  api: (token: string) => Pick<TelegramApi, "getMe" | "recentChats" | "sendMessage">;
  settings: () => Promise<Settings>;
  logger: Logger;
  now: () => Date;
}

export async function handleTelegramApi(
  method: string,
  route: string,
  request: Request,
  deps: TelegramApiDeps,
): Promise<Response | null> {
  if (route === "/telegram" && method === "GET") return json(await status(deps));
  if (route === "/telegram/chats" && method === "GET") return chats(deps);
  if (route === "/telegram/test" && method === "POST") {
    const body = (await readJson(request).catch(() => null)) as { kind?: unknown } | null;
    return test(deps, body?.kind === "digest" ? "digest" : "summary");
  }
  if (route === "/telegram" || route.startsWith("/telegram/")) {
    return json<ApiErrorBody>({ error: "Not found" }, 404);
  }
  return null;
}

async function status(deps: TelegramApiDeps): Promise<TelegramStatusResponse> {
  const tg = deps.config.telegram;
  const base = {
    tokenSet: deps.token !== null,
    chatId: tg?.chatId ?? null,
    issue: deps.config.telegramIssue,
    dashboardUrl: deps.config.dashboardUrl,
  };
  if (!deps.token) return { ...base, bot: null, botError: null };
  try {
    const me = await deps.api(deps.token).getMe();
    return { ...base, bot: { username: me.username, name: me.first_name }, botError: null };
  } catch (err) {
    return { ...base, bot: null, botError: describe(err) };
  }
}

async function chats(deps: TelegramApiDeps): Promise<Response> {
  if (!deps.token) {
    return json<ApiErrorBody>({ error: "未设置 TELEGRAM_BOT_TOKEN" }, 409);
  }
  try {
    const list = await deps.api(deps.token).recentChats();
    return json<TelegramChatsResponse>({
      items: list.map((c) => ({ id: String(c.id), type: c.type, label: chatLabel(c) })),
    });
  } catch (err) {
    return json<ApiErrorBody>({ error: describe(err) }, 502);
  }
}

async function test(deps: TelegramApiDeps, kind: "summary" | "digest"): Promise<Response> {
  const tg = deps.config.telegram;
  if (!tg) {
    return json<ApiErrorBody>(
      { error: deps.config.telegramIssue ?? "还没配置 Telegram 机器人" },
      409,
    );
  }
  const settings = await deps.settings();
  const channel = telegramChannel(
    tg,
    deps.config.dashboardUrl,
    { telegramSummaries: true, telegramDigests: true, telegramQuiet: settings.telegramQuiet },
    deps.api(tg.token),
  );
  try {
    await channel.send(kind === "digest" ? sampleDigest(deps) : sampleNotice(deps));
    deps.logger.info("telegram_test_sent", { kind });
    return json<TelegramTestResponse>({ ok: true });
  } catch (err) {
    return json<ApiErrorBody>({ error: describe(err) }, 502);
  }
}

function sampleNotice(deps: TelegramApiDeps): SummaryNotice {
  const now = deps.now();
  return {
    kind: "summary",
    id: null,
    category: "action_required",
    categoryLabel: "测试",
    importance: "high",
    importanceLabel: "高",
    confidence: 0.92,
    subject: "测试消息：账单将于 12 月 10 日到期",
    title: "[验证码 482913] 测试消息：账单将于 12 月 10 日到期",
    summary: "测试消息。真实邮件此处为摘要：发件人、事项、需要的操作。",
    keyPoints: ["验证码默认遮罩，用下方按钮复制", "金额、单号点按复制"],
    code: "482913",
    facts: [
      { label: "金额", value: "¥3,200.00" },
      { label: "截止", value: "12月10日" },
      { label: "单号", value: "SF1234567890" },
    ],
    sender: { name: deps.config.sender.name, address: deps.config.sender.address },
    envelopeTo: deps.config.sender.address,
    receivedAt: now,
    when: formatTime(now, deps.config.timezone),
    auth: { spf: "pass", dkim: "pass", dmarc: "pass", authservId: null },
    spoofWarning: false,
    path: "测试消息",
    urgent: true,
  };
}

function sampleDigest(deps: TelegramApiDeps): DigestNotice {
  const now = deps.now();
  const at = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000).toISOString();
  const rec = (
    id: string,
    over: Partial<MessageRecord> & Pick<MessageRecord, "subject" | "category">,
  ): MessageRecord => ({
    id,
    receivedAt: at(Number(id) * 37),
    messageId: null,
    fromAddress: "noreply@example.com",
    fromName: "示例发件人",
    toAddress: deps.config.sender.address,
    importance: "low",
    confidence: 0.9,
    summary: "这是一条示例摘要。",
    keyInfo: {},
    action: "digest",
    decisionSource: "ai",
    decisionReason: "分类设为收进日报",
    auth: { spf: "pass", dkim: "pass", dmarc: "pass", authservId: null },
    classifierTrace: null,
    rawKey: null,
    digestedAt: null,
    settingsVersion: null,
    rulesVersion: null,
    senderRuleId: null,
    ...over,
  });
  return toDigestNotice(
    [
      rec("1", { subject: "你的订单已发货", category: "transaction", fromName: "示例商城" }),
      rec("2", { subject: "十一月账单明细", category: "transaction", fromName: "示例银行" }),
      rec("3", { subject: "退款已到账", category: "transaction", fromName: "示例商城" }),
      rec("4", { subject: "发票已开具", category: "transaction", fromName: "示例服务" }),
      rec("5", { subject: "本周技术周报", category: "newsletter", fromName: "示例周刊" }),
      rec("6", { subject: "黑五最后一天", category: "promotion", fromName: "示例品牌" }),
      rec("7", {
        subject: "你的账户存在异常，请立即验证",
        category: "phishing",
        action: "quarantine",
        decisionReason: "AI 判为钓鱼",
      }),
    ],
    now,
    deps.config.timezone,
  );
}

function describe(err: unknown): string {
  if (err instanceof TelegramError) {
    if (err.code === 401) return "TELEGRAM_BOT_TOKEN 无效";
    if (err.code === 400 && /chat not found/i.test(err.message)) {
      return "会话不存在：检查 TELEGRAM_CHAT_ID，并先给机器人发一条消息";
    }
    if (err.code === 403) return "机器人被屏蔽或已移出群组";
    if (err.code === 409) {
      return "机器人设置了 webhook，无法查找会话";
    }
    return err.message;
  }
  return err instanceof Error ? err.message : String(err);
}
