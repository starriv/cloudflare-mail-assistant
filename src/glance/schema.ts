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

const RawImportantSchema = z.object({
  title: z.string().transform((s) => truncate(singleLine(s), 60)),
  summary: z.string().transform((s) => truncate(singleLine(s), 220)),
  urgency: z.enum(["urgent", "action", "info"]).catch("action"),
  tag: z
    .string()
    .catch("待跟进")
    .transform((s) => truncate(singleLine(s), 20) || "待跟进"),
  messageIds: z.array(z.string()).catch([]),
});

const RawNormalSchema = z.object({
  title: z.string().transform((s) => truncate(singleLine(s), 60)),
  summary: z.string().transform((s) => truncate(singleLine(s), 180)),
  category: z.enum(CATEGORIES).catch("notification"),
  messageIds: z.array(z.string()).catch([]),
});

const RawLowGroupSchema = z.object({
  category: z.enum(CATEGORIES).catch("promotion"),
  label: z
    .string()
    .catch("")
    .transform((s) => truncate(singleLine(s), 30)),
  summary: z.string().transform((s) => truncate(singleLine(s), 180)),
  messageIds: z.array(z.string()).catch([]),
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
  messageIds: z.array(z.string()).catch([]),
});

export const GlanceAiOutputSchema = z.object({
  overview: z
    .string()
    .transform((s) => truncate(singleLine(s), 320))
    .pipe(z.string().min(1)),
  importantItems: z.array(RawImportantSchema).catch([]),
  normalItems: z.array(RawNormalSchema).catch([]),
  lowPriorityGroups: z.array(RawLowGroupSchema).catch([]),
  todos: z.array(RawTodoSchema).catch([]),
});

export const GLANCE_JSON_SCHEMA = {
  type: "object",
  properties: {
    overview: { type: "string" },
    importantItems: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          summary: { type: "string" },
          urgency: { type: "string", enum: ["urgent", "action", "info"] },
          tag: { type: "string" },
          messageIds: { type: "array", items: { type: "string" } },
        },
        required: ["title", "summary", "urgency", "tag", "messageIds"],
      },
    },
    normalItems: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          summary: { type: "string" },
          category: { type: "string", enum: [...CATEGORIES] },
          messageIds: { type: "array", items: { type: "string" } },
        },
        required: ["title", "summary", "category", "messageIds"],
      },
    },
    lowPriorityGroups: {
      type: "array",
      items: {
        type: "object",
        properties: {
          category: { type: "string", enum: [...CATEGORIES] },
          label: { type: "string" },
          summary: { type: "string" },
          messageIds: { type: "array", items: { type: "string" } },
        },
        required: ["category", "label", "summary", "messageIds"],
      },
    },
    todos: {
      type: "array",
      items: {
        type: "object",
        properties: {
          fingerprint: { type: "string" },
          title: { type: "string" },
          detail: { type: "string" },
          priority: { type: "string", enum: ["high", "medium"] },
          dueAt: { type: ["string", "null"] },
          messageIds: { type: "array", items: { type: "string" } },
        },
        required: ["fingerprint", "title", "detail", "priority", "dueAt", "messageIds"],
      },
    },
  },
  required: ["overview", "importantItems", "normalItems", "lowPriorityGroups", "todos"],
} as const;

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

export function extractGlanceOutput(
  raw: unknown,
  messagesById: ReadonlyMap<string, MessageRecord>,
): ExtractedGlanceOutput {
  const parsed = parseRawGlanceJson(raw);
  const validated = GlanceAiOutputSchema.parse(parsed);

  const filterIds = (ids: readonly string[]) => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const id of ids) {
      if (messagesById.has(id) && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  };

  const importantItems: GlanceImportantItem[] = [];
  for (let i = 0; i < validated.importantItems.length; i++) {
    const item = validated.importantItems[i];
    if (!item?.title || !item.summary) continue;
    const messageIds = filterIds(item.messageIds);
    if (messageIds.length === 0) continue;
    importantItems.push({
      id: `imp-${i + 1}`,
      title: item.title,
      summary: item.summary,
      urgency: item.urgency,
      tag: item.tag,
      messageIds,
      threadIds: collectThreads(messageIds, messagesById),
      senderSummary: summarizeSenders(messageIds, messagesById),
      keyInfo: mergeKeyInfo(messageIds, messagesById),
    });
  }

  const normalItems: GlanceNormalItem[] = [];
  for (let i = 0; i < validated.normalItems.length; i++) {
    const item = validated.normalItems[i];
    if (!item?.title || !item.summary) continue;
    const messageIds = filterIds(item.messageIds);
    if (messageIds.length === 0) continue;
    normalItems.push({
      id: `norm-${i + 1}`,
      title: item.title,
      summary: item.summary,
      category: item.category,
      messageIds,
      senderSummary: summarizeSenders(messageIds, messagesById),
      keyInfo: mergeKeyInfo(messageIds, messagesById),
    });
  }

  const lowPriorityGroups: GlanceLowPriorityGroup[] = [];
  for (const g of validated.lowPriorityGroups) {
    if (!g.summary) continue;
    const messageIds = filterIds(g.messageIds);
    if (messageIds.length === 0) continue;
    lowPriorityGroups.push({
      category: g.category,
      label: g.label || DEFAULT_GROUP_LABELS[g.category] || g.category,
      count: messageIds.length,
      summary: g.summary,
      messageIds,
    });
  }

  const seenFingerprints = new Set<string>();
  const todos: GlanceTodoDraft[] = [];
  for (let i = 0; i < validated.todos.length; i++) {
    const t = validated.todos[i];
    if (!t?.title) continue;
    const sourceMessageIds = filterIds(t.messageIds);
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
