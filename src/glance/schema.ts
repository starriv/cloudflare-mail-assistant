import { z } from "zod";
import { CATEGORIES, type Category, type KeyInfo, type MessageRecord } from "../domain/types";
import { singleLine, truncate } from "../lib/text";
import type {
  GlanceImportantItem,
  GlanceLowPriorityGroup,
  GlanceNormalItem,
  GlanceReport,
  GlanceTodoDraft,
} from "./types";

const RefSchema = z.union([z.string(), z.number()]);

const RawImportantSchema = z.object({
  title: z.string().transform((s) => truncate(singleLine(s), 60)),
  summary: z.string().transform((s) => truncate(singleLine(s), 220)),
  urgency: z.enum(["urgent", "action", "info"]).catch("action"),
  tag: z
    .string()
    .catch("需跟进")
    .transform((s) => truncate(singleLine(s), 20) || "需跟进"),
  messageIds: z.array(RefSchema).catch([]),
});

const RawNormalSchema = z.object({
  title: z.string().transform((s) => truncate(singleLine(s), 60)),
  summary: z.string().transform((s) => truncate(singleLine(s), 180)),
  category: z.enum(CATEGORIES).catch("notification"),
  messageIds: z.array(RefSchema).catch([]),
});

const RawLowGroupSchema = z.object({
  category: z.enum(CATEGORIES).catch("promotion"),
  label: z
    .string()
    .catch("")
    .transform((s) => truncate(singleLine(s), 30)),
  summary: z.string().transform((s) => truncate(singleLine(s), 180)),
  messageIds: z.array(RefSchema).catch([]),
});

const RawTodoSchema = z.object({
  fingerprint: z
    .string()
    .catch("")
    .transform((s) => normalizeFingerprint(s)),
  title: z.string().transform((s) => truncate(singleLine(s), 80)),
  detail: z
    .string()
    .catch("")
    .transform((s) => truncate(singleLine(s), 180)),
  priority: z.enum(["high", "medium"]).catch("medium"),
  dueAt: z
    .string()
    .nullable()
    .optional()
    .transform((v) => {
      if (!v) return null;
      const cleaned = truncate(singleLine(v), 40);
      return cleaned && cleaned !== "null" && cleaned !== "无" ? cleaned : null;
    }),
  messageIds: z.array(RefSchema).catch([]),
});

export const GlanceAiOutputSchema = z.object({
  overview: z
    .string()
    .transform((s) => truncate(singleLine(s).replace(/^[:：,\-—\s]+/, ""), 320))
    .pipe(z.string().min(1)),
  importantItems: z.array(RawImportantSchema).catch([]),
  normalItems: z.array(RawNormalSchema).catch([]),
  lowPriorityGroups: z.array(RawLowGroupSchema).catch([]),
  todos: z.array(RawTodoSchema).catch([]),
});

export interface ExtractedGlanceOutput {
  report: GlanceReport;
  todos: GlanceTodoDraft[];
}

const DEFAULT_GROUP_LABELS: Partial<Record<Category, string>> = {
  promotion: "促销推广",
  newsletter: "新闻订阅",
  notification: "服务通知",
  transaction: "交易账单",
};

interface ResolvedImportant {
  title: string;
  summary: string;
  urgency: "urgent" | "action" | "info";
  tag: string;
  messageIds: string[];
}

interface ResolvedNormal {
  title: string;
  summary: string;
  category: Category;
  messageIds: string[];
}

interface ResolvedLow {
  category: Category;
  label: string;
  summary: string;
  messageIds: string[];
}

export function extractGlanceOutput(
  raw: unknown,
  messagesById: ReadonlyMap<string, MessageRecord>,
  orderedMessages?: readonly MessageRecord[],
): ExtractedGlanceOutput {
  const parsed = parseRawGlanceJson(raw);
  const validated = GlanceAiOutputSchema.parse(parsed);

  const resolveIds = (refs: readonly (string | number)[]): string[] => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const rawRef of refs) {
      let resolved: string | undefined;
      if (typeof rawRef === "number") {
        if (Number.isInteger(rawRef) && rawRef >= 1 && orderedMessages?.[rawRef - 1]) {
          resolved = orderedMessages[rawRef - 1]?.id;
        }
      } else {
        const trimmed = rawRef.trim();
        if (messagesById.has(trimmed)) {
          resolved = trimmed;
        } else {
          const match = /^#?m?(\d+)$/i.exec(trimmed);
          if (match) {
            const idx = Number(match[1]);
            if (Number.isInteger(idx) && idx >= 1 && orderedMessages?.[idx - 1]) {
              resolved = orderedMessages[idx - 1]?.id;
            }
          }
        }
      }
      if (resolved && !seen.has(resolved)) {
        seen.add(resolved);
        out.push(resolved);
      }
    }
    return out;
  };

  // 先解析待办，供后续校验「重要待跟进」与「了解一下」是否一致
  const seenFingerprints = new Set<string>();
  const todos: GlanceTodoDraft[] = [];
  const todoMsgIds = new Set<string>();
  const highTodoMsgIds = new Set<string>();

  for (let i = 0; i < validated.todos.length; i++) {
    const t = validated.todos[i];
    if (!t?.title) continue;
    const sourceMessageIds = resolveIds(t.messageIds);
    if (sourceMessageIds.length === 0) continue;
    const sourceThreadIds = collectThreads(sourceMessageIds, messagesById);
    const baseFp =
      t.fingerprint ||
      normalizeFingerprint(sourceThreadIds[0] ? `thread-${sourceThreadIds[0]}` : `todo-${i + 1}`);
    let fp = baseFp;
    if (seenFingerprints.has(fp)) {
      fp = `${baseFp}-${i + 1}`;
    }
    seenFingerprints.add(fp);
    for (const id of sourceMessageIds) {
      todoMsgIds.add(id);
      if (t.priority === "high") highTodoMsgIds.add(id);
    }
    todos.push({
      fingerprint: fp,
      title: t.title,
      detail: t.detail,
      priority: t.priority,
      dueAt: t.dueAt,
      sourceMessageIds,
      sourceThreadIds,
    });
  }

  const rawImportant: ResolvedImportant[] = [];
  for (const item of validated.importantItems) {
    if (!item.title || !item.summary) continue;
    const messageIds = resolveIds(item.messageIds);
    if (messageIds.length === 0) continue;
    rawImportant.push({
      title: item.title,
      summary: item.summary,
      urgency: item.urgency,
      tag: item.tag,
      messageIds,
    });
  }

  const rawNormal: ResolvedNormal[] = [];
  for (const item of validated.normalItems) {
    if (!item.title || !item.summary) continue;
    const messageIds = resolveIds(item.messageIds);
    if (messageIds.length === 0) continue;
    rawNormal.push({
      title: item.title,
      summary: item.summary,
      category: item.category,
      messageIds,
    });
  }

  const rawLow: ResolvedLow[] = [];
  for (const g of validated.lowPriorityGroups) {
    if (!g.summary) continue;
    const messageIds = resolveIds(g.messageIds);
    if (messageIds.length === 0) continue;
    rawLow.push({
      category: g.category,
      label: g.label || DEFAULT_GROUP_LABELS[g.category] || g.category,
      summary: g.summary,
      messageIds,
    });
  }

  // 一致性纠偏：关联了 high 待办，或关联待办且为系统重点/需处理邮件的条目，自动归入 importantItems
  const promotedImportant: ResolvedImportant[] = [];
  const unpromotedNormal: ResolvedNormal[] = [];
  for (const item of rawNormal) {
    const hasHigh = item.messageIds.some((id) => highTodoMsgIds.has(id));
    const hasFocusOrActionTodo = item.messageIds.some((id) => {
      if (!todoMsgIds.has(id)) return false;
      const msg = messagesById.get(id);
      return msg?.action === "forward" || msg?.category === "action_required";
    });
    if (hasHigh || hasFocusOrActionTodo) {
      promotedImportant.push({
        title: item.title,
        summary: item.summary,
        urgency: hasHigh ? "urgent" : "action",
        tag: hasHigh ? "需尽快处理" : "需跟进",
        messageIds: item.messageIds,
      });
    } else {
      unpromotedNormal.push(item);
    }
  }

  const combinedImportant = [...rawImportant, ...promotedImportant];
  const claimedImportantIds = new Set<string>(combinedImportant.flatMap((x) => x.messageIds));

  // 三层互斥：去掉已归入 importantItems 的邮件，再解决 normalItems 与 lowPriorityGroups 的重叠
  const dedupedNormalStage = unpromotedNormal
    .map((item) => ({
      ...item,
      messageIds: item.messageIds.filter((id) => !claimedImportantIds.has(id)),
    }))
    .filter((item) => item.messageIds.length > 0);

  const dedupedLowStage = rawLow
    .map((g) => ({
      ...g,
      messageIds: g.messageIds.filter((id) => !claimedImportantIds.has(id)),
    }))
    .filter((g) => g.messageIds.length > 0);

  const normalIdSet = new Set(dedupedNormalStage.flatMap((item) => item.messageIds));
  const moveToLowIds = new Set<string>();
  const keepInNormalIds = new Set<string>();

  for (const g of dedupedLowStage) {
    for (const id of g.messageIds) {
      if (!normalIdSet.has(id)) continue;
      const msg = messagesById.get(id);
      if (
        msg?.action === "inbox" &&
        (msg.category === "promotion" || msg.category === "newsletter")
      ) {
        moveToLowIds.add(id);
      } else {
        keepInNormalIds.add(id);
      }
    }
  }

  const importantItems: GlanceImportantItem[] = combinedImportant.map((item, i) => ({
    id: `imp-${i + 1}`,
    title: item.title,
    summary: item.summary,
    urgency: item.urgency,
    tag: item.tag,
    messageIds: item.messageIds,
    threadIds: collectThreads(item.messageIds, messagesById),
    senderSummary: summarizeSenders(item.messageIds, messagesById),
    keyInfo: mergeKeyInfo(item.messageIds, messagesById),
  }));

  const normalItems: GlanceNormalItem[] = dedupedNormalStage
    .map((item) => ({
      ...item,
      messageIds: item.messageIds.filter((id) => !moveToLowIds.has(id)),
    }))
    .filter((item) => item.messageIds.length > 0)
    .map((item, i) => ({
      id: `norm-${i + 1}`,
      title: item.title,
      summary: item.summary,
      category: item.category,
      messageIds: item.messageIds,
      senderSummary: summarizeSenders(item.messageIds, messagesById),
      keyInfo: mergeKeyInfo(item.messageIds, messagesById),
    }));

  const lowPriorityGroups: GlanceLowPriorityGroup[] = dedupedLowStage
    .map((g) => {
      const messageIds = g.messageIds.filter((id) => !keepInNormalIds.has(id));
      return {
        category: g.category,
        label: g.label,
        count: messageIds.length,
        summary: g.summary,
        messageIds,
      };
    })
    .filter((g) => g.messageIds.length > 0);

  return {
    report: {
      overview: validated.overview,
      importantItems,
      normalItems,
      lowPriorityGroups,
    },
    todos,
  };
}

function parseRawGlanceJson(raw: unknown): unknown {
  const candidate = unwrapModelOutput(raw);
  if (candidate && typeof candidate === "object") return candidate;

  if (typeof candidate === "string") {
    const cleaned = candidate
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
    const direct = tryParseJson(cleaned);
    if (direct !== null) return direct;
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) {
      const sliced = tryParseJson(cleaned.slice(start, end + 1));
      if (sliced !== null) return sliced;
    }
  }
  throw new Error("AI 速览模型未返回有效的 JSON 报告");
}

function unwrapModelOutput(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const obj = raw as Record<string, unknown>;
  if ("response" in obj && obj.response !== undefined && obj.response !== null) {
    return obj.response;
  }
  const choices = obj.choices;
  if (Array.isArray(choices) && choices.length > 0) {
    const first = choices[0] as { message?: { content?: unknown } } | undefined;
    if (first?.message?.content !== undefined) return first.message.content;
  }
  if ("overview" in obj) return obj;
  return undefined;
}

function tryParseJson(text: string): unknown | null {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function normalizeFingerprint(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function collectThreads(
  messageIds: readonly string[],
  messagesById: ReadonlyMap<string, MessageRecord>,
): string[] {
  const seen = new Set<string>();
  const threads: string[] = [];
  for (const id of messageIds) {
    const rec = messagesById.get(id);
    const tid = rec?.threadId || rec?.id;
    if (tid && !seen.has(tid)) {
      seen.add(tid);
      threads.push(tid);
    }
  }
  return threads;
}

function summarizeSenders(
  messageIds: readonly string[],
  messagesById: ReadonlyMap<string, MessageRecord>,
): string {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const id of messageIds) {
    const rec = messagesById.get(id);
    if (!rec) continue;
    const label = rec.fromName || rec.fromAddress;
    if (!seen.has(label)) {
      seen.add(label);
      names.push(label);
    }
  }
  if (names.length <= 2) return names.join("、");
  return `${names.slice(0, 2).join("、")} 等 ${names.length} 位发件人`;
}

function mergeKeyInfo(
  messageIds: readonly string[],
  messagesById: ReadonlyMap<string, MessageRecord>,
): KeyInfo {
  const out: KeyInfo = {};
  for (const id of messageIds) {
    const k = messagesById.get(id)?.keyInfo;
    if (!k) continue;
    if (!out.verificationCode && k.verificationCode) out.verificationCode = k.verificationCode;
    if (!out.amount && k.amount) out.amount = k.amount;
    if (!out.deadline && k.deadline) out.deadline = k.deadline;
    if (!out.trackingNumber && k.trackingNumber) out.trackingNumber = k.trackingNumber;
  }
  return out;
}
