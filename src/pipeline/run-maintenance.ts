import type { Config } from "../config";
import type { Logger } from "../lib/logger";
import type { MessageStore } from "../ports";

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

  const purgedTodos = deps.purgeGlanceTodosBefore
    ? await deps.purgeGlanceTodosBefore(cutoff).catch((err: unknown) => {
        deps.logger.error("glance_todo_purge_failed", { error: String(err) });
        return 0;
      })
    : 0;

  deps.logger.info("maintenance_done", { purged, purgedTodos });
  return { purged, purgedTodos };
}
