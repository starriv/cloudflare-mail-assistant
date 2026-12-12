import type { MessageRecord } from "../domain/types";
import { normalizeGlance, sourceText } from "./schema";
import type { GlanceStateRecord } from "./types";

export function isStaleRunning(record: GlanceStateRecord, now: Date): boolean {
  const updated = Date.parse(record.updatedAt);
  return (
    record.status === "running" && (!Number.isFinite(updated) || now.getTime() - updated >= 120_000)
  );
}

// 快照只提供分组。用户更改邮件状态后，读取时即可更新速览和首页，无需再次调用模型。
export function projectGlance(
  record: GlanceStateRecord,
  messages: MessageRecord[],
  now: Date,
): GlanceStateRecord {
  const state = isStaleRunning(record, now)
    ? { ...record, status: "error" as const, lastError: "上次整理未完成，请重新整理。" }
    : { ...record };
  const report = state.report;
  if (!report) return state;
  const live = new Map(messages.map((m) => [m.id, m]));
  const focusCount = messages.filter((m) => m.action === "forward").length;
  const groups = [...report.importantItems, ...report.normalItems, ...report.lowPriorityGroups];
  const ids = groups.flatMap((g) => g.messageIds);
  const unchanged =
    ids.length === messages.length &&
    new Set(ids).size === ids.length &&
    ids.every((id) => live.has(id)) &&
    !report.importantItems.some((item) =>
      item.messageIds.some((id) => live.get(id)?.category === "verification"),
    );
  if (!unchanged) {
    // 混合分组可能包含已删邮件的主题、摘要或金额。拆开后只采用仍可见的来源。
    const intact = (group: { messageIds: string[] }) =>
      group.messageIds.every((id) => live.has(id));
    const importantItems = report.importantItems.flatMap((item) => {
      if (intact(item)) {
        const { title, summary, urgency, tag, messageIds } = item;
        return [{ title, summary, urgency, tag, messageIds }];
      }
      return item.messageIds.flatMap((id) => {
        const message = live.get(id);
        if (!message || message.category === "verification") return [];
        return [
          { ...sourceText(message), urgency: "action" as const, tag: "需跟进", messageIds: [id] },
        ];
      });
    });
    const current = normalizeGlance(
      {
        overview: "",
        todos: [],
        importantItems,
        normalItems: report.normalItems.filter(intact),
        lowPriorityGroups: report.lowPriorityGroups.filter(intact),
      },
      live,
    );
    state.report = current.report;
  }
  return {
    ...state,
    sourceCount: messages.length,
    focusCount,
    normalCount: messages.length - focusCount,
    latestMessageAt: messages[0]?.receivedAt ?? null,
  };
}
