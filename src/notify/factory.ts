import type { Config } from "../config";
import type { Settings } from "../policy/schema";
import type { NoticeChannel } from "./channel";
import { TelegramApi } from "./telegram/api";
import { TelegramChannel } from "./telegram/channel";
import { summaryTemplate } from "./telegram/templates";

type ChannelSettings = Pick<Settings, "telegramSummaries" | "telegramQuiet">;

export function createChannels(
  config: Pick<Config, "telegram" | "dashboardUrl">,
  settings: ChannelSettings,
): NoticeChannel[] {
  const channels: NoticeChannel[] = [];
  if (config.telegram && settings.telegramSummaries) {
    channels.push(telegramChannel(config.telegram, config.dashboardUrl, settings));
  }
  return channels;
}

export function telegramChannel(
  tg: NonNullable<Config["telegram"]>,
  dashboardUrl: string | null,
  settings: ChannelSettings,
  api: Pick<TelegramApi, "sendMessage"> = new TelegramApi(tg.token),
): TelegramChannel {
  const opts = { dashboardUrl, quietNonUrgent: settings.telegramQuiet };
  return new TelegramChannel(api, {
    chatId: tg.chatId,
    summaries: settings.telegramSummaries,
    templates: { summary: summaryTemplate(opts) },
  });
}
