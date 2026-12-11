import { type AiRunner, callModel } from "../classify/runtime";
import type { AiGatewayConfig } from "../config";
import type { KeyInfo, MessageRecord } from "../domain/types";
import { errorFields, type Logger } from "../lib/logger";
import { singleLine, truncate } from "../lib/text";
import {
  type GlanceExistingTodoPromptVar,
  type GlanceMessagePromptVar,
  renderGlanceSystem,
  renderGlanceUser,
} from "../prompts";
import type { GlanceRepository } from "./repository";
import { extractGlanceOutput } from "./schema";
import type {
  GlanceConfigDto,
  GlanceReport,
  GlanceResponse,
  GlanceSourcePreview,
  GlanceStateDto,
  GlanceStateRecord,
  GlanceTodoDto,
  GlanceTodoRecord,
  GlanceTriggerReason,
} from "./types";

export interface GlanceServiceDeps {
  repo: GlanceRepository;
  ai: AiRunner;
  model: string;
  gateway: AiGatewayConfig | null;
  timezone: string;
  config: GlanceConfigDto;
  logger: Logger;
  now: () => Date;
  timeoutMs?: number;
}

export interface RefreshGlanceOptions {
  trigger: GlanceTriggerReason;
  triggerMessageId?: string | null;
  force?: boolean;
  windowHours?: number;
}

const STALE_RUNNING_MS = 120_000;

export class GlanceService {
  private readonly timeoutMs: number;

  constructor(private readonly deps: GlanceServiceDeps) {
    this.timeoutMs = deps.timeoutMs ?? 50_000;
  }

  async getGlance(): Promise<GlanceResponse> {
    const now = this.deps.now();
    const [stateRecord, todos] = await Promise.all([
      this.deps.repo.getState(),
      this.deps.repo.listTodos(),
    ]);

    const referencedIds = collectReferencedMessageIds(stateRecord?.report ?? null, todos);
    const sources = await this.deps.repo.getSourcePreviews(referencedIds);

    return {
      state: toStateDto(stateRecord, this.deps.config, now),
      todos: todos.map((t) => attachTodoSources(t, sources)),
      sources,
      config: this.deps.config,
    };
  }

  async refresh(opts: RefreshGlanceOptions): Promise<GlanceResponse> {
    const now = this.deps.now();
    const nowIso = now.toISOString();
    const windowHours = opts.windowHours ?? this.deps.config.windowHours;
    const maxMessages = this.deps.config.maxMessages;
    const windowStart = new Date(now.getTime() - windowHours * 3600_000);
    const windowStartIso = windowStart.toISOString();

    if (!this.deps.config.enabled && opts.trigger === "email") {
      return this.getGlance();
    }

    const [prevState, messages, existingTodos] = await Promise.all([
      this.deps.repo.getState(),
      this.deps.repo.listWindowMessages({ windowStart, now, limit: maxMessages }),
      this.deps.repo.listTodos(),
    ]);

    const sourceSignature = await computeSourceSignature(windowHours, maxMessages, messages);
    if (
      !opts.force &&
      prevState?.status === "ready" &&
      prevState.sourceSignature === sourceSignature
    ) {
      return this.getGlance();
    }

    const focusCount = messages.filter((m) => m.action === "forward").length;
    const normalCount = messages.length - focusCount;
    const latestMessageAt = messages[0]?.receivedAt ?? null;

    const generation = await this.deps.repo.markRunning({
      windowHours,
      windowMaxMessages: maxMessages,
      windowStart: windowStartIso,
      windowEnd: nowIso,
      triggerReason: opts.trigger,
      triggerMessageId: opts.triggerMessageId ?? null,
      updatedAt: nowIso,
    });

    if (messages.length === 0) {
      const emptyReport: GlanceReport = {
        overview: `${formatChineseRange(windowHours)}没有未读邮件，收件箱很清爽。`,
        importantItems: [],
        normalItems: [],
        lowPriorityGroups: [],
      };
      await this.deps.repo.saveReady({
        generation,
        force: Boolean(opts.force),
        windowHours,
        windowMaxMessages: maxMessages,
        windowStart: windowStartIso,
        windowEnd: nowIso,
        sourceCount: 0,
        focusCount: 0,
        normalCount: 0,
        sourceSignature,
        latestMessageAt: null,
        triggerReason: opts.trigger,
        triggerMessageId: opts.triggerMessageId ?? null,
        report: emptyReport,
        updatedAt: this.deps.now().toISOString(),
      });
      return this.getGlance();
    }

    try {
      const indexById = new Map<string, number>();
      for (let i = 0; i < messages.length; i++) {
        const m = messages[i];
        if (m) indexById.set(m.id, i + 1);
      }
      const system = renderGlanceSystem();
      const user = renderGlanceUser({
        now: nowIso,
        timezone: this.deps.timezone,
        windowRange: formatChineseRange(windowHours),
        windowStart: windowStartIso,
        windowEnd: nowIso,
        messageCount: messages.length,
        focusCount,
        normalCount,
        existingTodos: toExistingTodoPromptVars(existingTodos, indexById),
        messages: toMessagePromptVars(messages),
      });

      const raw = await callModel(
        this.deps.ai,
        {
          model: this.deps.model,
          maxBodyChars: 12_000,
          timeoutMs: this.timeoutMs,
          gateway: this.deps.gateway,
        },
        {
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
          max_tokens: 1600,
          temperature: 0.1,
        },
        opts.triggerMessageId ?? `glance-${generation}`,
      );

      const messagesById = new Map(messages.map((m) => [m.id, m]));
      const extracted = extractGlanceOutput(raw, messagesById, messages);
      const finishedAt = this.deps.now();

      const { applied } = await this.deps.repo.saveReady({
        generation,
        force: Boolean(opts.force),
        windowHours,
        windowMaxMessages: maxMessages,
        windowStart: windowStartIso,
        windowEnd: nowIso,
        sourceCount: messages.length,
        focusCount,
        normalCount,
        sourceSignature,
        latestMessageAt,
        triggerReason: opts.trigger,
        triggerMessageId: opts.triggerMessageId ?? null,
        report: extracted.report,
        updatedAt: finishedAt.toISOString(),
      });

      if (applied) {
        await this.deps.repo.mergeTodos(extracted.todos, finishedAt);
      }

      this.deps.logger.info("glance_updated", {
        trigger: opts.trigger,
        sourceCount: messages.length,
        important: extracted.report.importantItems.length,
        todos: extracted.todos.length,
        applied,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.deps.logger.warn("glance_refresh_failed", {
        trigger: opts.trigger,
        ...errorFields(err),
      });
      await this.deps.repo.saveError({
        generation,
        error: msg,
        updatedAt: this.deps.now().toISOString(),
      });
      if (opts.trigger === "manual") {
        throw err;
      }
    }

    return this.getGlance();
  }
}

export async function computeSourceSignature(
  windowHours: number,
  maxMessages: number,
  messages: readonly MessageRecord[],
): Promise<string> {
  const payload = [
    `${windowHours}:${maxMessages}`,
    ...messages.map((m) => `${m.id}:${m.action}:${m.updatedAt ?? m.receivedAt}`),
  ].join("|");
  const bytes = new TextEncoder().encode(payload);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function toExistingTodoPromptVars(
  todos: readonly GlanceTodoRecord[],
  indexById: ReadonlyMap<string, number>,
): GlanceExistingTodoPromptVar[] {
  return todos.slice(0, 30).map((t) => {
    const refs = t.sourceMessageIds
      .map((id) => indexById.get(id))
      .filter((n): n is number => n !== undefined)
      .map((n) => `#${n}`);
    return {
      fingerprint: t.fingerprint,
      status: t.status,
      title: sanitizeText(t.title, 80),
      refs: refs.join(",") || "无",
    };
  });
}

function toMessagePromptVars(messages: readonly MessageRecord[]): GlanceMessagePromptVar[] {
  const threadRefs = new Map<string, string>();
  return messages.map((m, idx) => {
    const sender = m.fromName ? `${m.fromName} <${m.fromAddress}>` : m.fromAddress;
    const rawThread = m.threadId || m.id;
    let threadRef = threadRefs.get(rawThread);
    if (!threadRef) {
      threadRef = `T${threadRefs.size + 1}`;
      threadRefs.set(rawThread, threadRef);
    }
    const contentSource = m.summary || m.snippet || "无";
    return {
      index: idx + 1,
      threadRef,
      action: m.action,
      category: m.category ?? "notification",
      importance: m.importance ?? "normal",
      receivedAt: m.receivedAt,
      sender: sanitizeText(sender, 100),
      subject: sanitizeText(m.subject || "(无主题)", 140),
      content: sanitizeText(contentSource, 200),
      keyInfoText: sanitizeText(formatKeyInfoText(m.keyInfo), 160),
    };
  });
}

function sanitizeText(value: string, maxLen: number): string {
  const cleaned = singleLine(value).replace(
    /<\/?\s*(?:unread_emails|existing_todos)\s*>/gi,
    "[tag]",
  );
  return truncate(cleaned, maxLen) || "无";
}

function formatKeyInfoText(k: KeyInfo): string {
  const parts: string[] = [];
  if (k.verificationCode) parts.push(`验证码=${k.verificationCode}`);
  if (k.amount) parts.push(`金额=${k.amount}`);
  if (k.deadline) parts.push(`截止=${k.deadline}`);
  if (k.trackingNumber) parts.push(`单号=${k.trackingNumber}`);
  return parts.length ? parts.join("；") : "无";
}

function collectReferencedMessageIds(
  report: GlanceReport | null,
  todos: readonly GlanceTodoRecord[],
): string[] {
  const ids = new Set<string>();
  if (report) {
    for (const item of report.importantItems) {
      for (const id of item.messageIds) ids.add(id);
    }
    for (const item of report.normalItems) {
      for (const id of item.messageIds) ids.add(id);
    }
    for (const group of report.lowPriorityGroups) {
      for (const id of group.messageIds) ids.add(id);
    }
  }
  for (const t of todos) {
    for (const id of t.sourceMessageIds) ids.add(id);
  }
  return [...ids];
}

function toStateDto(
  record: GlanceStateRecord | null,
  config: GlanceConfigDto,
  now: Date,
): GlanceStateDto {
  if (!record) {
    const windowEnd = now.toISOString();
    const windowStart = new Date(now.getTime() - config.windowHours * 3600_000).toISOString();
    return {
      status: "idle",
      windowHours: config.windowHours,
      windowMaxMessages: config.maxMessages,
      windowStart,
      windowEnd,
      sourceCount: 0,
      focusCount: 0,
      normalCount: 0,
      latestMessageAt: null,
      triggerReason: "manual",
      triggerMessageId: null,
      report: null,
      lastError: null,
      generation: 0,
      updatedAt: windowEnd,
      lastSucceededAt: null,
    };
  }
  const updatedMs = Date.parse(record.updatedAt);
  const isStaleRunning =
    record.status === "running" &&
    Number.isFinite(updatedMs) &&
    now.getTime() - updatedMs > STALE_RUNNING_MS;

  return {
    status: isStaleRunning ? "error" : record.status,
    windowHours: record.windowHours,
    windowMaxMessages: record.windowMaxMessages,
    windowStart: record.windowStart,
    windowEnd: record.windowEnd,
    sourceCount: record.sourceCount,
    focusCount: record.focusCount,
    normalCount: record.normalCount,
    latestMessageAt: record.latestMessageAt,
    triggerReason: record.triggerReason,
    triggerMessageId: record.triggerMessageId,
    report: record.report,
    lastError: isStaleRunning ? "上次后台汇总超时或被中断，请重新汇总" : record.lastError,
    generation: record.generation,
    updatedAt: record.updatedAt,
    lastSucceededAt: record.lastSucceededAt,
  };
}

function formatChineseRange(hours: number): string {
  return hours >= 48 && hours % 24 === 0 ? `最近 ${hours / 24} 天` : `最近 ${hours} 小时`;
}

export function attachTodoSources(
  todo: GlanceTodoRecord,
  sources: Readonly<Record<string, GlanceSourcePreview>>,
): GlanceTodoDto {
  return {
    ...todo,
    sources: todo.sourceMessageIds
      .map((id) => sources[id])
      .filter((s): s is GlanceSourcePreview => Boolean(s)),
  };
}
