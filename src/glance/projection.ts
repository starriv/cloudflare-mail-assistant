import { followUpStatus } from "../domain/message-state";
import type { MessageRecord } from "../domain/types";
import { IMPORTANT_TAG, normalizeGlance, sourceText } from "./schema";
import type { GlanceImportantItem, GlanceReport, GlanceStateRecord } from "./types";

export function isStaleRunning(record: GlanceStateRecord, now: Date): boolean {
  const updated = Date.parse(record.updatedAt);
  return (
    record.status === "running" && (!Number.isFinite(updated) || now.getTime() - updated >= 120_000)
  );
}

// 旧报告的标签和概览可能把「重点」直接写成待跟进。只按实时邮件状态展示跟进，
// 保留具体的内容标签和独立的 AI 待办，不能因一封完成就关闭整组任务。
const FOLLOW_UP_TEXT =
  /(?<![无無不])(?<!不再)(?<![没沒]有)(?:待|需要?)(?:[尽盡]快)?(?:跟[进進]|[处處]理)/;

function applyGlanceFollowUp(
  report: GlanceReport,
  messagesById: ReadonlyMap<string, MessageRecord>,
): GlanceReport {
  let staleOverview = false;
  const importantItems = report.importantItems.map((item): GlanceImportantItem => {
    const states = item.messageIds.map((id) => {
      const message = messagesById.get(id);
      return message && followUpStatus(message);
    });
    if (states.some((state) => state !== "pending")) staleOverview = true;
    const done = states.length > 0 && states.every((state) => state === "done");
    if (!done && item.tag && item.tag !== IMPORTANT_TAG && !FOLLOW_UP_TEXT.test(item.tag))
      return item;
    const pending = states.includes("pending");
    return {
      ...item,
      tag: pending ? "待跟进" : IMPORTANT_TAG,
      urgency: !done && item.urgency === "urgent" ? "urgent" : pending ? "action" : "info",
    };
  });
  return {
    ...report,
    importantItems,
    overview: staleOverview && FOLLOW_UP_TEXT.test(report.overview) ? "" : report.overview,
  };
}

// 用户更改邮件状态后，读取时即可更新速览和首页，无需再次调用模型。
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
  let visible = report;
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
          {
            ...sourceText(message),
            urgency: "info" as const,
            tag: IMPORTANT_TAG,
            messageIds: [id],
          },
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
    visible = current.report;
  }
  return {
    ...state,
    report: applyGlanceFollowUp(visible, live),
    sourceCount: messages.length,
    focusCount,
    normalCount: messages.length - focusCount,
    latestMessageAt: messages[0]?.receivedAt ?? null,
  };
}
