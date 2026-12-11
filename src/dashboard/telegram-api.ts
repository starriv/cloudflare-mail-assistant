import type { Config } from "../config";
import type { Logger } from "../lib/logger";
import { telegramChannel } from "../notify/factory";
import type { SummaryNotice } from "../notify/notice";
import { chatLabel, type TelegramApi, TelegramError } from "../notify/telegram/api";
import type { Settings } from "../policy/schema";
import { formatTime } from "../render/format";
import type {
  ApiErrorBody,
  TelegramChatsResponse,
  TelegramStatusResponse,
  TelegramTestResponse,
} from "./contract";
import { json } from "./http";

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
  _request: Request,
  deps: TelegramApiDeps,
): Promise<Response | null> {
  if (route === "/telegram" && method === "GET") return json(await status(deps));
  if (route === "/telegram/chats" && method === "GET") return chats(deps);
  if (route === "/telegram/test" && method === "POST") {
    return test(deps);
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

async function test(deps: TelegramApiDeps): Promise<Response> {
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
    { telegramSummaries: true, telegramQuiet: settings.telegramQuiet },
    deps.api(tg.token),
  );
  try {
    await channel.send(sampleNotice(deps));
    deps.logger.info("telegram_test_sent", { kind: "summary" });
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
