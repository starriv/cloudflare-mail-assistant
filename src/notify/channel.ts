import { errorFields, type Logger } from "../lib/logger";
import type { Notice } from "./notice";

export interface Template<N extends Notice, Out> {
  render(notice: N): Out;
}

export interface NoticeChannel {
  readonly name: string;
  accepts(notice: Notice): boolean;
  send(notice: Notice): Promise<void>;
}

export interface ChannelResult {
  channel: string;
  ok: boolean;
  error?: string;
}

export async function broadcast(
  channels: readonly NoticeChannel[],
  notice: Notice,
  logger: Logger,
): Promise<ChannelResult[]> {
  const results: ChannelResult[] = [];
  for (const ch of channels) {
    try {
      if (!ch.accepts(notice)) continue;
      await ch.send(notice);
      logger.info("notice_sent", { channel: ch.name, kind: notice.kind });
      results.push({ channel: ch.name, ok: true });
    } catch (err) {
      logger.warn("notice_failed", { channel: ch.name, kind: notice.kind, ...errorFields(err) });
      results.push({
        channel: ch.name,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return results;
}
