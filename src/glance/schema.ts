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

// 单条模型输出异常时，只跳过该条，保留其余有效结果。
function validItems<T>(schema: z.ZodType<T>) {
  return z
    .array(z.unknown())
    .catch([])
    .transform((values) =>
      values.flatMap((value) => {
        const result = schema.safeParse(value);
        return result.success ? [result.data] : [];
      }),
    );
}
const refs = validItems(z.union([z.string(), z.number()]));

export const IMPORTANT_TAG = "重点邮件";

const RawImportantSchema = z.object({
  title: z.string().transform((s) => truncate(singleLine(s), 60)),
  summary: z.string().transform((s) => truncate(singleLine(s), 220)),
  urgency: z.enum(["urgent", "action", "info"]).catch("action"),
  tag: z
    .string()
    .catch(IMPORTANT_TAG)
    .transform((s) => truncate(singleLine(s), 20) || IMPORTANT_TAG),
  messageIds: refs,
});

const RawNormalSchema = z.object({
  title: z.string().transform((s) => truncate(singleLine(s), 60)),
  summary: z.string().transform((s) => truncate(singleLine(s), 180)),
  category: z.enum(CATEGORIES).catch("notification"),
  messageIds: refs,
});

const RawLowGroupSchema = z.object({
  category: z.enum(CATEGORIES).catch("promotion"),
  label: z
    .string()
    .catch("")
    .transform((s) => truncate(singleLine(s), 30)),
  summary: z.string().transform((s) => truncate(singleLine(s), 180)),
  messageIds: refs,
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
  messageIds: refs,
});

export const GlanceAiOutputSchema = z.object({
  overview: z
    .string()
    .transform((s) => truncate(singleLine(s).replace(/^[：:，,。；;、.\-–—\s]+/, ""), 320))
    .pipe(z.string().min(1)),
  importantItems: validItems(RawImportantSchema),
  normalItems: validItems(RawNormalSchema),
  lowPriorityGroups: validItems(RawLowGroupSchema),
  todos: validItems(RawTodoSchema),
});

export interface ExtractedGlanceOutput {
  report: GlanceReport;
  todos: GlanceTodoDraft[];
}

const DEFAULT_GROUP_LABELS: Partial<Record<Category, string>> = {
  verification: "验证码",
  promotion: "促销推广",
  newsletter: "新闻订阅",
  notification: "服务通知",
  transaction: "交易账单",
};

function isVerificationMessage(
  id: string,
  messagesById: ReadonlyMap<string, MessageRecord>,
): boolean {
  return messagesById.get(id)?.category === "verification";
}

export function extractGlanceOutput(
  raw: unknown,
  messagesById: ReadonlyMap<string, MessageRecord>,
  orderedMessages?: readonly MessageRecord[],
): ExtractedGlanceOutput {
  const parsed = parseRawGlanceJson(raw);
  return normalizeGlance(GlanceAiOutputSchema.parse(parsed), messagesById, orderedMessages);
}

export function normalizeGlance(
  validated: z.output<typeof GlanceAiOutputSchema>,
  messagesById: ReadonlyMap<string, MessageRecord>,
  orderedMessages?: readonly MessageRecord[],
): ExtractedGlanceOutput {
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
      if (resolved && messagesById.has(resolved) && !seen.has(resolved)) {
        seen.add(resolved);
        out.push(resolved);
      }
    }
    return out;
  };

  const importantItems: GlanceImportantItem[] = [];
  const normalItems: GlanceNormalItem[] = [];
  const lowPriorityGroups: GlanceLowPriorityGroup[] = [];
  const todos: GlanceTodoDraft[] = [];
  const claimed = new Set<string>();
  const available = (ids: string[]) => ids.filter((id) => !claimed.has(id));
  const verification = (id: string) => isVerificationMessage(id, messagesById);

  // 混合条目里的标题和动作可能来自验证码，不能只删掉编号再沿用其文案。
  const byFingerprint = new Map<string, GlanceTodoDraft>();
  for (const t of validated.todos) {
    const ids = resolveIds(t.messageIds);
    if (!t.title || !ids.length || ids.some(verification)) continue;
    const threads = collectThreads(ids, messagesById);
    const fingerprint = t.fingerprint || normalizeFingerprint(`todo-${[...ids].sort()[0]}`);
    const existing = byFingerprint.get(fingerprint);
    if (existing) {
      existing.sourceMessageIds = [...new Set([...existing.sourceMessageIds, ...ids])];
      existing.sourceThreadIds = collectThreads(existing.sourceMessageIds, messagesById);
      if (t.priority === "high") existing.priority = "high";
      continue;
    }
    const todo = {
      fingerprint,
      title: t.title,
      detail: t.detail,
      priority: t.priority,
      dueAt: t.dueAt,
      sourceMessageIds: ids,
      sourceThreadIds: threads,
    };
    todos.push(todo);
    byFingerprint.set(fingerprint, todo);
  }

  const todoIds = new Set(todos.flatMap((t) => t.sourceMessageIds));
  const urgentIds = new Set(
    todos.filter((t) => t.priority === "high").flatMap((t) => t.sourceMessageIds),
  );
  const addImportant = (
    messageIds: string[],
    fields: Pick<GlanceImportantItem, "title" | "summary" | "urgency" | "tag">,
  ) => {
    if (!messageIds.length) return;
    for (const id of messageIds) claimed.add(id);
    importantItems.push({
      ...fields,
      id: `imp-${importantItems.length + 1}`,
      messageIds,
      urgency: messageIds.some((id) => urgentIds.has(id)) ? "urgent" : fields.urgency,
      threadIds: collectThreads(messageIds, messagesById),
      senderSummary: summarizeSenders(messageIds, messagesById),
      keyInfo: mergeKeyInfo(messageIds, messagesById),
    });
  };
  for (const item of validated.importantItems) {
    const ids = resolveIds(item.messageIds);
    if (ids.some(verification) || !item.title || !item.summary) {
      for (const id of available(ids)) {
        const m = messagesById.get(id);
        if (!m || verification(id) || todoIds.has(id)) continue;
        if (m.category === "action_required" || m.action === "forward") {
          addImportant([id], { ...sourceText(m), urgency: "info", tag: IMPORTANT_TAG });
        }
      }
      continue;
    }
    addImportant(available(ids), item);
  }
  // 只提升确实需要处理的邮件。没有对应摘要时，待办本身也足以说明要做什么。
  for (const item of validated.normalItems) {
    const ids = resolveIds(item.messageIds);
    if (
      !item.title ||
      !item.summary ||
      ids.some(verification) ||
      !ids.every((id) => todoIds.has(id))
    )
      continue;
    const high = ids.some((id) => urgentIds.has(id));
    addImportant(available(ids), {
      title: item.title,
      summary: item.summary,
      urgency: high ? "urgent" : "action",
      tag: IMPORTANT_TAG,
    });
  }
  for (const t of todos) {
    addImportant(available(t.sourceMessageIds), {
      title: t.title,
      summary: t.detail || t.title,
      urgency: t.priority === "high" ? "urgent" : "action",
      tag: IMPORTANT_TAG,
    });
  }

  const low = validated.lowPriorityGroups.filter((g) => g.summary);
  const lowIds = new Set(low.flatMap((g) => resolveIds(g.messageIds)));
  const preferLow = (id: string) => {
    const m = messagesById.get(id);
    return m?.action === "inbox" && (m.category === "promotion" || m.category === "newsletter");
  };
  for (const item of validated.normalItems) {
    if (!item.title || !item.summary) continue;
    const ids = resolveIds(item.messageIds);
    if (ids.some(verification)) continue;
    const messageIds = available(ids).filter((id) => !(lowIds.has(id) && preferLow(id)));
    if (!messageIds.length) continue;
    for (const id of messageIds) claimed.add(id);
    normalItems.push({
      ...item,
      id: `norm-${normalItems.length + 1}`,
      messageIds,
      senderSummary: summarizeSenders(messageIds, messagesById),
      keyInfo: mergeKeyInfo(messageIds, messagesById),
    });
  }
  function addLow(category: Category, label: string, summary: string, ids: string[]) {
    const messageIds = available(ids);
    if (!messageIds.length) return;
    for (const id of messageIds) claimed.add(id);
    const group = lowPriorityGroups.find((g) => g.category === category);
    if (group) {
      group.messageIds.push(...messageIds);
      group.count = group.messageIds.length;
      if (summary !== group.summary)
        group.summary = truncate([group.summary, summary].join(" "), 180);
    } else {
      lowPriorityGroups.push({
        category,
        label: label || DEFAULT_GROUP_LABELS[category] || category,
        count: messageIds.length,
        summary,
        messageIds,
      });
    }
  }
  for (const g of low) {
    const ids = resolveIds(g.messageIds);
    if (g.category !== "verification" && !ids.some(verification))
      addLow(g.category, g.label, g.summary, ids);
  }
  addLow(
    "verification",
    "验证码",
    "一次性登录验证码或临时代码，无需跟进。",
    [...messagesById.keys()].filter(verification),
  );

  // 模型漏列或输出空摘要时保留原邮件入口，避免把尚未阅读的邮件误报为零。
  for (const [id, m] of messagesById) {
    if (claimed.has(id)) continue;
    const fields = sourceText(m);
    if (m.category === "action_required" || m.action === "forward") {
      addImportant([id], { ...fields, urgency: "info", tag: IMPORTANT_TAG });
    } else if (preferLow(id) && m.category) {
      addLow(m.category, "", fields.summary, [id]);
    } else {
      normalItems.push({
        ...fields,
        id: `norm-${normalItems.length + 1}`,
        category: m.category ?? "notification",
        messageIds: [id],
        senderSummary: summarizeSenders([id], messagesById),
        keyInfo: m.keyInfo,
      });
    }
  }
  return {
    // 快照保留原始标签和紧急度，避免在全部完成期间刷新后无法恢复提示。
    report: { overview: validated.overview, importantItems, normalItems, lowPriorityGroups },
    todos,
  };
}

export function sourceText(m: MessageRecord) {
  return {
    title: truncate(singleLine(m.subject) || "(无主题)", 60),
    summary: truncate(singleLine(m.summary || m.snippet || m.subject || m.fromAddress), 180),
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
