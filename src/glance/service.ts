import { type AiRunner, callModel } from "../classify/runtime";
import type { AiGatewayConfig } from "../config";
import type { MessageRecord } from "../domain/types";
import { errorFields, type Logger } from "../lib/logger";
import {
  type GlanceExistingTodoPromptVar,
  type GlanceMessagePromptVar,
  renderGlanceSystem,
  renderGlanceUser,
  renderSender,
} from "../prompts";
import { isStaleRunning } from "./projection";
import type { GlanceRepository } from "./repository";
import { extractGlanceOutput, normalizeGlance } from "./schema";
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

export class GlanceModelError extends Error {}

export class GlanceService {
  private readonly timeoutMs: number;

  constructor(private readonly deps: GlanceServiceDeps) {
    this.timeoutMs = deps.timeoutMs ?? 50_000;
  }

  async getGlance(): Promise<GlanceResponse> {
    const now = this.deps.now();
    const [{ state: stateRecord }, todos] = await Promise.all([
      this.deps.repo.current(now),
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
    await this.runRefresh(opts);
    return this.getGlance();
  }

  async refreshOnEmail(triggerMessageId: string): Promise<void> {
    // 收信后台任务只写快照，不再把全部待办和邮件预览读回。
    await this.runRefresh({ trigger: "email", triggerMessageId });
  }

  private async runRefresh(opts: RefreshGlanceOptions): Promise<void> {
    const { repo, config } = this.deps;
    if (!config.enabled && opts.trigger === "email") return;

    const windowHours = opts.windowHours ?? config.windowHours;
    const maxMessages = config.maxMessages;
    // 先读刷新序号再选邮件。连续冲突时让正在执行的任务完成，避免无限重试。
    for (let attempt = 0; attempt < 3; attempt++) {
      const prev = await repo.getState();
      const now = this.deps.now();
      const nowIso = now.toISOString();
      const windowStart = new Date(now.getTime() - windowHours * 3600_000);
      const messages = await repo.listWindowMessages({ windowStart, now, limit: maxMessages });
      const sourceSignature = await computeSourceSignature(windowHours, maxMessages, messages);
      if (
        prev?.sourceSignature === sourceSignature &&
        ((prev.status === "running" && !isStaleRunning(prev, now)) ||
          (prev.status === "ready" && !opts.force))
      ) {
        return;
      }
      const input = {
        windowHours,
        windowMaxMessages: maxMessages,
        windowStart: windowStart.toISOString(),
        windowEnd: nowIso,
        triggerReason: opts.trigger,
        triggerMessageId: opts.triggerMessageId ?? null,
        sourceSignature,
      };
      const generation = await repo.markRunning({
        ...input,
        previousGeneration: prev?.generation ?? 0,
        updatedAt: nowIso,
      });
      if (!generation) continue;

      const focusCount = messages.filter((m) => m.action === "forward").length;
      const normalCount = messages.length - focusCount;
      try {
        const extracted = messages.some((m) => m.category !== "verification")
          ? await this.generate(
              messages,
              { ...input, focusCount },
              opts.triggerMessageId ?? `glance-${generation}`,
            )
          : normalizeGlance(
              {
                overview: "",
                importantItems: [],
                normalItems: [],
                lowPriorityGroups: [],
                todos: [],
              },
              new Map(messages.map((m) => [m.id, m])),
            );
        const { applied } = await repo.saveReady({
          ...input,
          generation,
          sourceCount: messages.length,
          focusCount,
          normalCount,
          latestMessageAt: messages[0]?.receivedAt ?? null,
          ...extracted,
          updatedAt: this.deps.now().toISOString(),
        });
        this.deps.logger.info("glance_updated", {
          trigger: opts.trigger,
          sourceCount: messages.length,
          important: extracted.report.importantItems.length,
          todos: extracted.todos.length,
          applied,
        });
      } catch (err) {
        const msg =
          err instanceof Error && /timeout|超时/i.test(err.message)
            ? "整理超时，请稍后重试。"
            : "整理失败，请稍后重试。";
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

      return;
    }
  }

  private async generate(
    messages: MessageRecord[],
    range: { windowHours: number; windowStart: string; windowEnd: string; focusCount: number },
    requestId: string,
  ) {
    const { focusCount } = range;
    const existingTodos = await this.deps.repo.listTodos();
    const indexById = new Map<string, number>();
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i];
      if (m) indexById.set(m.id, i + 1);
    }
    const messagesById = new Map(messages.map((m) => [m.id, m]));
    const system = renderGlanceSystem();
    const user = renderGlanceUser({
      now: range.windowEnd,
      timezone: this.deps.timezone,
      windowHours: range.windowHours,
      windowStart: range.windowStart,
      windowEnd: range.windowEnd,
      messageCount: messages.length,
      focusCount,
      normalCount: messages.length - focusCount,
      existingTodos: toExistingTodoPromptVars(existingTodos, indexById, messagesById),
      messages: toMessagePromptVars(messages),
    });

    try {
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
        requestId,
      );

      return extractGlanceOutput(raw, messagesById, messages);
    } catch (err) {
      throw new GlanceModelError(err instanceof Error ? err.message : "模型暂时不可用");
    }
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
  messagesById: ReadonlyMap<string, MessageRecord>,
): GlanceExistingTodoPromptVar[] {
  const activeThreads = new Set(
    [...messagesById.values()]
      .filter((m) => m.category !== "verification")
      .map((m) => m.threadId || m.id),
  );
  return todos
    .filter((t) => {
      const inWindow = t.sourceMessageIds.filter((id) => messagesById.has(id));
      if (inWindow.length > 0) {
        return inWindow.some((id) => messagesById.get(id)?.category !== "verification");
      }
      return t.status === "open" && t.sourceThreadIds.some((tid) => activeThreads.has(tid));
    })
    .slice(0, 30)
    .map((t) => {
      const refs = t.sourceMessageIds
        .map((id) => indexById.get(id))
        .filter((n): n is number => n !== undefined);
      return {
        fingerprint: t.fingerprint,
        status: t.status,
        title: t.title,
        refs,
      };
    });
}

function toMessagePromptVars(messages: readonly MessageRecord[]): GlanceMessagePromptVar[] {
  const threadRefs = new Map<string, number>();
  return messages.map((m, idx) => {
    const sender = renderSender(m.fromName, m.fromAddress);
    const rawThread = m.threadId || m.id;
    let threadRef = threadRefs.get(rawThread);
    if (!threadRef) {
      threadRef = threadRefs.size + 1;
      threadRefs.set(rawThread, threadRef);
    }
    const contentSource = m.summary || m.snippet || "";
    return {
      index: idx + 1,
      threadRef,
      action: m.action,
      category: m.category ?? "notification",
      importance: m.importance ?? "normal",
      receivedAt: m.receivedAt,
      sender,
      subject: m.subject,
      content: contentSource,
      keyInfo: m.keyInfo,
    };
  });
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
  return {
    status: record.status,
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
    lastError: record.lastError,
    generation: record.generation,
    updatedAt: record.updatedAt,
    lastSucceededAt: record.lastSucceededAt,
  };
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
