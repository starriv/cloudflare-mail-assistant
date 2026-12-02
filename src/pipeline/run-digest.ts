import type { Config } from "../config";
import type { Logger } from "../lib/logger";
import { broadcast, type NoticeChannel } from "../notify/channel";
import { toDigestNotice } from "../notify/notice";
import type { Mailer, MessageStore } from "../ports";
import { renderDigestMail } from "../render/digest-mail";

export interface DigestDeps {
  config: Config;
  mailer: Mailer;
  channels: readonly NoticeChannel[];
  store: MessageStore;
  /** 删除过期 R2 对象；R2 不再依赖整桶生命周期规则（它无法区分标星/已发送/草稿附件） */
  rawStorage?: { delete(keys: string[]): Promise<void> };
  logger: Logger;
  now: () => Date;
}

export interface DigestResult {
  sent: boolean;
  count: number;
  purged: number;
}

const BATCH_LIMIT = 500;
const MAX_BATCHES = 10;

export async function runDigest(deps: DigestDeps): Promise<DigestResult> {
  const now = deps.now();
  let sent = false;
  let count = 0;

  for (let batch = 0; batch < MAX_BATCHES; batch++) {
    const records = await deps.store.listUndigested(BATCH_LIMIT);
    if (!records.length) break;

    const hasContent = records.some((r) => r.action !== "forward");
    if (hasContent) {
      await deps.mailer.send(renderDigestMail({ records, now, config: deps.config }));
      sent = true;
      if (deps.channels.length) {
        await broadcast(
          deps.channels,
          toDigestNotice(records, now, deps.config.timezone),
          deps.logger,
        );
      }
    }
    await deps.store.markDigested(
      records.map((r) => r.id),
      now,
    );
    count += records.length;
    if (records.length < BATCH_LIMIT) break;
  }

  const cutoff = new Date(now.getTime() - deps.config.retentionDays * 86_400_000);
  const { purged, rawKeys } = await deps.store.purgeBefore(cutoff);
  if (rawKeys.length && deps.rawStorage) {
    // R2 单次 delete 最多 1000 个键；失败只记日志，残留对象下次也不会再被引用
    for (let i = 0; i < rawKeys.length; i += 1000) {
      await deps.rawStorage.delete(rawKeys.slice(i, i + 1000)).catch((err: unknown) => {
        deps.logger.error("raw_purge_failed", { count: rawKeys.length, error: String(err) });
      });
    }
  }
  if (deps.store.purgeExpiredAux) {
    await deps.store.purgeExpiredAux(now);
  }

  deps.logger.info("digest_done", { sent, count, purged });
  return { sent, count, purged };
}
