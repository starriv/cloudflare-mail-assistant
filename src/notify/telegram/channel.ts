import type { NoticeChannel, Template } from "../channel";
import type { Notice, SummaryNotice } from "../notice";
import type { TelegramApi } from "./api";
import type { TelegramMessage } from "./templates";

export interface TelegramChannelOptions {
  chatId: string;
  summaries: boolean;
  templates: {
    summary: Template<SummaryNotice, TelegramMessage>;
  };
}

export class TelegramChannel implements NoticeChannel {
  readonly name = "telegram";

  constructor(
    private readonly api: Pick<TelegramApi, "sendMessage">,
    private readonly opts: TelegramChannelOptions,
  ) {}

  accepts(notice: Notice): boolean {
    return notice.kind === "summary" && this.opts.summaries;
  }

  async send(notice: Notice): Promise<void> {
    const msg = this.opts.templates.summary.render(notice);
    await this.api.sendMessage({
      chat_id: this.opts.chatId,
      text: msg.text,
      parse_mode: "HTML",
      disable_notification: msg.silent,
      link_preview_options: { is_disabled: true },
      ...(msg.buttons.length ? { reply_markup: { inline_keyboard: [msg.buttons] } } : {}),
    });
  }
}
