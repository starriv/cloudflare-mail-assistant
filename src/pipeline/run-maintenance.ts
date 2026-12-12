import type { Config } from "../config";
import type { Logger } from "../lib/logger";
import { type MessageStore, RAW_DELETE_LIMIT } from "../ports";

export interface MaintenanceDeps {
  config: Pick<Config, "retentionDays">;
  store: MessageStore;
  /** 删除过期 R2 对象（.eml 原文与孤立上传附件） */
  rawStorage?: { delete(keys: string[]): Promise<void> };
  /** 清理超过保留期的已完成或已忽略 AI 速览待办 */
  purgeGlanceTodosBefore?: (cutoff: Date) => Promise<number>;
  logger: Logger;
  now: () => Date;
}

export interface MaintenanceResult {
  purged: number;
  purgedTodos: number;
}

export async function runMaintenance(deps: MaintenanceDeps): Promise<MaintenanceResult> {
  const now = deps.now();
  const cutoff = new Date(now.getTime() - deps.config.retentionDays * 86_400_000);
  const { purged, rawKeys } = await deps.store.purgeBefore(cutoff, now);
  if (deps.rawStorage) {
    // 一批失败后继续处理后面的对象。失败的键保留在数据库，下一次清理会重试。
    let page = rawKeys;
    while (page.length) {
      for (let i = 0; i < page.length; i += RAW_DELETE_LIMIT) {
        const keys = page.slice(i, i + RAW_DELETE_LIMIT);
        try {
          await deps.rawStorage.delete(keys);
          await deps.store.ackRawDeletes?.(keys);
        } catch (err) {
          deps.logger.error("raw_purge_failed", { count: keys.length, error: String(err) });
        }
      }
      const last = page.at(-1);
      if (!last || page.length < RAW_DELETE_LIMIT || !deps.store.pendingRawDeletes) break;
      page = await deps.store.pendingRawDeletes(last);
    }
  }

  const purgedTodos = deps.purgeGlanceTodosBefore
    ? await deps.purgeGlanceTodosBefore(cutoff).catch((err: unknown) => {
        deps.logger.error("glance_todo_purge_failed", { error: String(err) });
        return 0;
      })
    : 0;

  await deps.store.purgeExpiredAux?.(now);
  deps.logger.info("maintenance_done", { purged, purgedTodos });
  return { purged, purgedTodos };
}
