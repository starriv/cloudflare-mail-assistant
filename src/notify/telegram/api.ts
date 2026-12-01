export type InlineButton =
  | { text: string; url: string }
  | { text: string; copy_text: { text: string } };

export interface SendMessageParams {
  chat_id: string;
  text: string;
  parse_mode: "HTML";
  disable_notification?: boolean;
  link_preview_options?: { is_disabled: boolean };
  reply_markup?: { inline_keyboard: InlineButton[][] };
}

export interface TelegramChat {
  id: number;
  type: "private" | "group" | "supergroup" | "channel";
  title?: string;
  username?: string;
  first_name?: string;
  last_name?: string;
}

interface Update {
  update_id: number;
  message?: { chat: TelegramChat; date: number };
  channel_post?: { chat: TelegramChat; date: number };
  my_chat_member?: { chat: TelegramChat; date: number };
}

export class TelegramError extends Error {
  override name = "TelegramError";
  constructor(
    message: string,
    readonly code: number,
    readonly retryAfter?: number,
  ) {
    super(message);
  }
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface TelegramApiOptions {
  timeoutMs?: number;
  fetch?: FetchLike;
  maxRetryAfter?: number;
  sleep?: (ms: number) => Promise<void>;
}

const BASE = "https://api.telegram.org";

export class TelegramApi {
  private readonly fetch: FetchLike;
  private readonly timeoutMs: number;
  private readonly maxRetryAfter: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(
    private readonly token: string,
    opts: TelegramApiOptions = {},
  ) {
    this.fetch = opts.fetch ?? ((input, init) => fetch(input, init));
    this.timeoutMs = opts.timeoutMs ?? 10_000;
    this.maxRetryAfter = opts.maxRetryAfter ?? 5;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  sendMessage(params: SendMessageParams): Promise<unknown> {
    return this.call("sendMessage", params);
  }

  getMe(): Promise<{ id: number; username: string; first_name: string }> {
    return this.call("getMe", {});
  }

  async recentChats(): Promise<TelegramChat[]> {
    const updates = await this.call<Update[]>("getUpdates", {
      limit: 100,
      allowed_updates: ["message", "channel_post", "my_chat_member"],
    });
    const seen = new Map<number, TelegramChat>();
    for (const u of [...updates].reverse()) {
      const chat = u.message?.chat ?? u.channel_post?.chat ?? u.my_chat_member?.chat;
      if (chat && !seen.has(chat.id)) seen.set(chat.id, chat);
    }
    return [...seen.values()];
  }

  private async call<T>(method: string, body: unknown, retried = false): Promise<T> {
    let res: Response;
    try {
      res = await this.fetch(`${BASE}/bot${this.token}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const timeout = err instanceof Error && err.name === "TimeoutError";
      throw new TelegramError(
        timeout ? `Telegram ${method} 超时` : `Telegram ${method} 网络错误`,
        0,
      );
    }
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      result?: T;
      description?: string;
      error_code?: number;
      parameters?: { retry_after?: number };
    } | null;
    if (data?.ok) return data.result as T;

    const code = data?.error_code ?? res.status;
    const retryAfter = data?.parameters?.retry_after;
    if (code === 429 && !retried && retryAfter !== undefined && retryAfter <= this.maxRetryAfter) {
      await this.sleep(retryAfter * 1000);
      return this.call<T>(method, body, true);
    }
    throw new TelegramError(
      `Telegram ${method} 失败（${code}）：${data?.description ?? "无响应内容"}`,
      code,
      retryAfter,
    );
  }
}

export function chatLabel(chat: TelegramChat): string {
  const name = chat.title ?? [chat.first_name, chat.last_name].filter(Boolean).join(" ");
  return chat.username ? `${name || chat.username}（@${chat.username}）` : name || String(chat.id);
}
