import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { D1MessageStore } from "../src/adapters/d1-store";
import { D1AttachmentsRepository } from "../src/api/attachments-repo";
import { D1TokenStore } from "../src/api/auth";
import { D1DevicesRepository } from "../src/api/devices-repo";
import { D1DraftsRepository } from "../src/api/drafts-repo";
import { D1IdempotencyRepository } from "../src/api/idempotency-repo";
import { D1MailboxRepository } from "../src/api/mailbox-repo";
import { D1NonceStore } from "../src/api/request-signing";
import { dispatchAuthenticatedV1, type V1ApiDeps } from "../src/api/router";
import type { AiRunner } from "../src/classify/runtime";
import { API_SCOPES, type MessageRecord } from "../src/domain/types";
import { D1GlanceRepository } from "../src/glance/repository";
import { extractGlanceOutput } from "../src/glance/schema";
import { GlanceService } from "../src/glance/service";
import { silentLogger } from "../src/lib/logger";
import type { Mailer } from "../src/ports";

function createSqliteD1(withV2 = true): { sqlite: DatabaseSync; db: D1Database } {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync("migrations/0001_init.sql", "utf8"));
  if (withV2) {
    sqlite.exec(readFileSync("migrations/0002_remove_digest_and_add_ai_glance.sql", "utf8"));
  }

  const makeStmt = (sql: string, bound: SQLInputValue[] = []): D1PreparedStatement => {
    const stmt: Partial<D1PreparedStatement> & { __sql?: string } = {
      __sql: sql,
      bind: (...values: unknown[]) => makeStmt(sql, values as SQLInputValue[]),
      async all<T = Record<string, unknown>>() {
        const results = sqlite.prepare(sql).all(...bound) as unknown as T[];
        return { results, success: true, meta: {} } as unknown as D1Result<T>;
      },
      async first<T = unknown>() {
        const row = sqlite.prepare(sql).get(...bound);
        return (row ?? null) as T | null;
      },
      async run<T = Record<string, unknown>>() {
        const info = sqlite.prepare(sql).run(...bound);
        return {
          results: [],
          success: true,
          meta: {
            changes: Number(info.changes),
            last_row_id: Number(info.lastInsertRowid),
          },
        } as unknown as D1Result<T>;
      },
    };
    return stmt as D1PreparedStatement;
  };

  const db = {
    prepare: (sql: string) => makeStmt(sql),
    async batch<T = unknown>(stmts: D1PreparedStatement[]) {
      const out: D1Result<T>[] = [];
      for (const s of stmts) {
        const rawSql = (s as unknown as { __sql?: string }).__sql?.trim().toUpperCase() ?? "";
        const isSelect = rawSql.startsWith("SELECT") || rawSql.includes("RETURNING");
        out.push(isSelect ? await s.all<T>() : await s.run<T>());
      }
      return out;
    },
  } as unknown as D1Database;

  return { sqlite, db };
}

function makeMsg(id: string, over: Partial<MessageRecord> = {}): MessageRecord {
  return {
    id,
    receivedAt: "2026-12-12T01:00:00.000Z",
    messageId: `<${id}@example.com>`,
    fromAddress: "sender@example.com",
    fromName: "Sender",
    toAddress: "me@mydomain.com",
    subject: `Subject ${id}`,
    category: "notification",
    importance: "normal",
    confidence: 0.9,
    summary: `Summary for ${id}`,
    keyInfo: {},
    action: "inbox",
    decisionSource: "ai",
    decisionReason: "归入普通收件",
    auth: { spf: "pass", dkim: "pass", dmarc: "pass", authservId: "mx.cloudflare.net" },
    classifierTrace: null,
    senderRuleId: null,
    rawKey: null,
    direction: "inbound",
    threadId: `thread-${id}`,
    inReplyTo: null,
    references: [],
    cc: [],
    bcc: [],
    replyTo: null,
    snippet: `Snippet for ${id}`,
    hasAttachments: false,
    isRead: false,
    isStarred: false,
    archivedAt: null,
    snoozedUntil: null,
    updatedAt: "2026-12-12T01:00:00.000Z",
    deletedAt: null,
    ...over,
  };
}

describe("0002 迁移脚本与 AI 速览引擎", () => {
  it("0002_remove_digest_and_add_ai_glance.sql 无损迁移旧 digest 数据与策略配置", () => {
    const { sqlite } = createSqliteD1(false);
    sqlite
      .prepare(
        `INSERT INTO messages (
          id, received_at, from_address, to_address, subject, action, decision_source, decision_reason, digested_at
        ) VALUES ('m-old', '2026-12-11T00:00:00Z', 'a@b.com', 'me@c.com', 'Old', 'digest', 'ai', 'old', '2026-12-11T08:00:00Z')`,
      )
      .run();
    sqlite
      .prepare(
        `INSERT INTO policies (kind, data, updated_by, updated_at)
         VALUES ('settings', '{"senderName":"测试","telegramDigests":true}', 'u', '2026-12-11T00:00:00Z')`,
      )
      .run();
    sqlite
      .prepare(
        `INSERT INTO policies (kind, data, updated_by, updated_at)
         VALUES ('rules', '{"categories":{"newsletter":{"action":"digest","review":false}}}', 'u', '2026-12-11T00:00:00Z')`,
      )
      .run();

    sqlite.exec(readFileSync("migrations/0002_remove_digest_and_add_ai_glance.sql", "utf8"));

    const msg = sqlite.prepare("SELECT action FROM messages WHERE id = 'm-old'").get() as {
      action: string;
    };
    expect(msg.action).toBe("inbox");

    const cols = sqlite.prepare("PRAGMA table_info(messages)").all() as { name: string }[];
    expect(cols.some((c) => c.name === "digested_at")).toBe(false);

    const settingsRow = sqlite
      .prepare("SELECT data FROM policies WHERE kind = 'settings'")
      .get() as { data: string };
    expect(JSON.parse(settingsRow.data)).toEqual({ senderName: "测试" });

    const rulesRow = sqlite.prepare("SELECT data FROM policies WHERE kind = 'rules'").get() as {
      data: string;
    };
    expect(JSON.parse(rulesRow.data)).toEqual({
      categories: { newsletter: { action: "inbox", review: false } },
    });
  });

  it("滑动窗口过滤只拉取窗口内未读、未归档、未拦截、未延后的收件并受上限约束", async () => {
    const { db } = createSqliteD1();
    const store = new D1MessageStore(db);
    const repo = new D1GlanceRepository(db);
    const now = new Date("2026-12-12T02:00:00.000Z");

    await store.save(
      makeMsg("valid-focus", { action: "forward", receivedAt: "2026-12-12T01:30:00.000Z" }),
    );
    await store.save(
      makeMsg("valid-inbox", { action: "inbox", receivedAt: "2026-12-12T01:00:00.000Z" }),
    );
    await store.save(
      makeMsg("older-valid", { action: "inbox", receivedAt: "2026-12-11T10:00:00.000Z" }),
    );
    await store.save(
      makeMsg("too-old", { action: "inbox", receivedAt: "2026-12-10T00:00:00.000Z" }),
    );
    await store.save(makeMsg("already-read", { isRead: true }));
    await store.save(makeMsg("archived", { archivedAt: "2026-12-12T01:10:00.000Z" }));
    await store.save(makeMsg("quarantined", { action: "quarantine" }));
    await store.save(makeMsg("snoozed", { snoozedUntil: "2026-12-12T10:00:00.000Z" }));
    await store.save(makeMsg("outbound", { direction: "outbound", action: "sent" }));

    const list = await repo.listWindowMessages({
      windowStart: new Date(now.getTime() - 24 * 3600_000),
      now,
      limit: 2,
    });
    expect(list.map((m) => m.id)).toEqual(["valid-focus", "valid-inbox"]);
  });

  it("自动汇总去重、空窗口短路、Todo 保留用户状态与错误降级", async () => {
    const { db } = createSqliteD1();
    const store = new D1MessageStore(db);
    const repo = new D1GlanceRepository(db);
    const now = new Date("2026-12-12T02:00:00.000Z");

    let aiCalls = 0;
    let shouldFail = false;
    const ai: AiRunner = {
      async run() {
        aiCalls++;
        if (shouldFail) throw new Error("workers ai timeout");
        return {
          response: {
            overview: "最近 24 小时共 2 封未读，1 件重要待跟进。",
            importantItems: [
              {
                title: "Cloudflare 账单扣款失败",
                summary: "请更换扣款银行卡。",
                urgency: "urgent",
                tag: "今天截止",
                messageIds: ["m1", "hallucinated-id"],
              },
            ],
            normalItems: [],
            lowPriorityGroups: [
              {
                category: "promotion",
                label: "促销推广",
                summary: "1 封优惠活动通知。",
                messageIds: ["m2"],
              },
            ],
            todos: [
              {
                fingerprint: "update-cf-card",
                title: "更换 Cloudflare 扣款银行卡",
                detail: "避免服务暂停",
                priority: "high",
                dueAt: "今天 23:59",
                messageIds: ["m1"],
              },
            ],
          },
        };
      },
    };

    const service = new GlanceService({
      repo,
      ai,
      model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
      gateway: null,
      timezone: "Asia/Shanghai",
      config: { enabled: true, windowHours: 24, maxMessages: 50 },
      logger: silentLogger,
      now: () => now,
    });

    // 1. 空窗口不调用 AI
    const emptyRes = await service.refresh({ trigger: "manual" });
    expect(aiCalls).toBe(0);
    expect(emptyRes.state.status).toBe("ready");
    expect(emptyRes.state.sourceCount).toBe(0);

    // 2. 写入两封未读邮件并触发汇总
    await store.save(
      makeMsg("m1", {
        action: "forward",
        keyInfo: { amount: "$48.20" },
        receivedAt: "2026-12-12T01:30:00.000Z",
      }),
    );
    await store.save(
      makeMsg("m2", {
        action: "inbox",
        category: "promotion",
        receivedAt: "2026-12-12T01:20:00.000Z",
      }),
    );

    const first = await service.refresh({ trigger: "email", triggerMessageId: "m1" });
    expect(aiCalls).toBe(1);
    expect(first.state.status).toBe("ready");
    expect(first.state.report?.importantItems[0]?.messageIds).toEqual(["m1"]);
    expect(first.state.report?.importantItems[0]?.keyInfo).toEqual({ amount: "$48.20" });
    expect(first.todos).toHaveLength(1);
    expect(first.todos[0]?.status).toBe("open");

    // 3. 集合未变化时，非强制触发跳过模型调用
    await service.refresh({ trigger: "email", triggerMessageId: "m1" });
    expect(aiCalls).toBe(1);

    // 4. 用户完成待办后，再次来新邮件重算时不能把已完成待办刷回 open
    const todoId = first.todos[0]?.id ?? "";
    await repo.patchTodo(todoId, "done", now);
    await store.save(makeMsg("m3", { action: "inbox", receivedAt: "2026-12-12T01:40:00.000Z" }));

    const second = await service.refresh({ trigger: "email", triggerMessageId: "m3" });
    expect(aiCalls).toBe(2);
    expect(second.todos[0]?.status).toBe("done");

    // 5. 自动更新失败时记录 lastError，但保留上一份可用报告
    shouldFail = true;
    await store.save(makeMsg("m4", { action: "inbox", receivedAt: "2026-12-12T01:50:00.000Z" }));
    const errored = await service.refresh({ trigger: "email", triggerMessageId: "m4" });
    expect(errored.state.status).toBe("error");
    expect(errored.state.lastError).toContain("workers ai timeout");
    expect(errored.state.report?.importantItems).toHaveLength(1);
  });

  it("并发保护：较早消息触发的慢结果不会覆盖较新的快照", async () => {
    const { db } = createSqliteD1();
    const repo = new D1GlanceRepository(db);

    const gen1 = await repo.markRunning({
      windowHours: 24,
      windowMaxMessages: 50,
      windowStart: "2026-12-11T02:00:00.000Z",
      windowEnd: "2026-12-12T02:00:00.000Z",
      triggerReason: "email",
      triggerMessageId: "m1",
      updatedAt: "2026-12-12T02:00:00.000Z",
    });
    const gen2 = await repo.markRunning({
      windowHours: 24,
      windowMaxMessages: 50,
      windowStart: "2026-12-11T02:01:00.000Z",
      windowEnd: "2026-12-12T02:01:00.000Z",
      triggerReason: "email",
      triggerMessageId: "m2",
      updatedAt: "2026-12-12T02:01:00.000Z",
    });

    const res2 = await repo.saveReady({
      generation: gen2,
      force: false,
      windowHours: 24,
      windowMaxMessages: 50,
      windowStart: "2026-12-11T02:01:00.000Z",
      windowEnd: "2026-12-12T02:01:00.000Z",
      sourceCount: 2,
      focusCount: 1,
      normalCount: 1,
      sourceSignature: "sig2",
      latestMessageAt: "2026-12-12T02:01:00.000Z",
      triggerReason: "email",
      triggerMessageId: "m2",
      report: {
        overview: "最新快照",
        importantItems: [],
        normalItems: [],
        lowPriorityGroups: [],
      },
      updatedAt: "2026-12-12T02:01:05.000Z",
    });
    expect(res2.applied).toBe(true);

    const res1 = await repo.saveReady({
      generation: gen1,
      force: false,
      windowHours: 24,
      windowMaxMessages: 50,
      windowStart: "2026-12-11T02:00:00.000Z",
      windowEnd: "2026-12-12T02:00:00.000Z",
      sourceCount: 1,
      focusCount: 1,
      normalCount: 0,
      sourceSignature: "sig1",
      latestMessageAt: "2026-12-12T02:00:00.000Z",
      triggerReason: "email",
      triggerMessageId: "m1",
      report: {
        overview: "旧快照",
        importantItems: [],
        normalItems: [],
        lowPriorityGroups: [],
      },
      updatedAt: "2026-12-12T02:01:10.000Z",
    });
    expect(res1.applied).toBe(false);
    expect((await repo.getState())?.report?.overview).toBe("最新快照");
  });

  it("API 路由支持 GET /glance、POST /glance/refresh 与 PATCH /glance/todos/:id 联动标为已读", async () => {
    const { db } = createSqliteD1();
    const store = new D1MessageStore(db);
    const glanceRepo = new D1GlanceRepository(db);
    const mailbox = new D1MailboxRepository(db);
    const now = new Date("2026-12-12T02:00:00.000Z");

    const msgId = "11111111-1111-4111-8111-111111111111";
    await store.save(makeMsg(msgId, { action: "forward" }));

    const ai: AiRunner = {
      async run() {
        return {
          response: {
            overview: "有 1 封重要邮件需要确认。",
            importantItems: [
              {
                title: "确认评审会议",
                summary: "对方询问周四评审时间。",
                urgency: "action",
                tag: "需回复",
                messageIds: [msgId],
              },
            ],
            normalItems: [],
            lowPriorityGroups: [],
            todos: [
              {
                fingerprint: "confirm-review-meeting",
                title: "回复确认周四评审时间",
                detail: "",
                priority: "high",
                dueAt: null,
                messageIds: [msgId],
              },
            ],
          },
        };
      },
    };

    const glance = new GlanceService({
      repo: glanceRepo,
      ai,
      model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
      gateway: null,
      timezone: "Asia/Shanghai",
      config: { enabled: true, windowHours: 24, maxMessages: 50 },
      logger: silentLogger,
      now: () => now,
    });

    const deps: V1ApiDeps = {
      tokens: new D1TokenStore(db),
      nonces: new D1NonceStore(db),
      mailbox,
      store,
      drafts: new D1DraftsRepository(db),
      attachments: new D1AttachmentsRepository(db),
      idempotency: new D1IdempotencyRepository(db),
      devices: new D1DevicesRepository(db),
      raw: { get: async () => null, put: async () => {} },
      archive: { put: async () => {} },
      mailer: { send: async () => ({}) } satisfies Mailer,
      glance,
      glanceRepo,
      sender: { address: "assistant@example.com", name: "邮件助手" },
      destination: "me@example.com",
      timezone: "Asia/Shanghai",
      retentionDays: 30,
      maxAttachBytes: 10 * 1024 * 1024,
      logger: silentLogger,
      now: () => now,
      newId: () => crypto.randomUUID(),
    };

    const call = (method: string, route: string, body?: unknown) => {
      const bodyBytes = body ? new TextEncoder().encode(JSON.stringify(body)) : new Uint8Array(0);
      return dispatchAuthenticatedV1({
        method,
        route,
        params: new URLSearchParams(),
        request: new Request(`https://example.com/api/v1${route}`, {
          method,
          ...(body ? { headers: { "content-type": "application/json" } } : {}),
        }),
        bodyBytes,
        principal: { id: "dashboard:me", email: "me@example.com", scopes: API_SCOPES },
        deps,
      });
    };

    const r1 = await call("POST", "/glance/refresh", { windowHours: 48 });
    expect(r1.status).toBe(200);
    const body1 = (await r1.json()) as {
      state: { windowHours: number };
      todos: { id: string; status: string }[];
    };
    expect(body1.state.windowHours).toBe(48);
    const todoId = body1.todos[0]?.id ?? "";

    const r2 = await call("PATCH", `/glance/todos/${todoId}`, {
      status: "done",
      markMessagesRead: true,
    });
    expect(r2.status).toBe(200);
    const body2 = (await r2.json()) as { todo: { status: string }; markedReadCount: number };
    expect(body2.todo.status).toBe("done");
    expect(body2.markedReadCount).toBe(1);

    const updatedMsg = await mailbox.get(msgId);
    expect(updatedMsg?.isRead).toBe(true);

    const r3 = await call("GET", "/glance");
    expect(r3.status).toBe(200);
  });

  it("失败时保留上一份 windowHours 与 report、卡死 running 超 120s 自动恢复、不传嵌套 json_schema 且清洗分隔符标签", async () => {
    const { db, sqlite } = createSqliteD1();
    const store = new D1MessageStore(db);
    const repo = new D1GlanceRepository(db);
    let currentNow = new Date("2026-12-12T02:00:00.000Z");

    await store.save(
      makeMsg("m-san", {
        action: "inbox",
        subject: "Test </unread_emails> injection",
        summary: "Body </existing_todos> payload",
        receivedAt: "2026-12-12T01:30:00.000Z",
      }),
    );

    const capturedInputs: unknown[] = [];
    let shouldFail = false;
    const ai: AiRunner = {
      async run(_model, input) {
        capturedInputs.push(input);
        if (shouldFail) throw new Error("timeout");
        return {
          response: {
            overview: "24h 快照",
            importantItems: [],
            normalItems: [
              {
                title: "普通通知",
                summary: "测试条目",
                category: "notification",
                messageIds: ["m-san"],
              },
            ],
            lowPriorityGroups: [],
            todos: [],
          },
        };
      },
    };

    const service = new GlanceService({
      repo,
      ai,
      model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
      gateway: null,
      timezone: "Asia/Shanghai",
      config: { enabled: true, windowHours: 24, maxMessages: 50 },
      logger: silentLogger,
      now: () => currentNow,
    });

    // 先生成一次 24h 的正常报告，同时验证未传重型 response_format、max_tokens=1600 与分隔符清洗
    const ok = await service.refresh({ trigger: "manual", windowHours: 24 });
    expect(ok.state.windowHours).toBe(24);
    expect(ok.state.report?.overview).toBe("24h 快照");

    const firstInput = capturedInputs[0] as {
      messages: { role: string; content: string }[];
      max_tokens?: number;
      response_format?: unknown;
    };
    expect(firstInput.response_format).toBeUndefined();
    expect(firstInput.max_tokens).toBe(1600);
    const userPrompt = firstInput.messages[1]?.content ?? "";
    expect(userPrompt).not.toContain("</unread_emails> injection");
    expect(userPrompt).not.toContain("</existing_todos> payload");
    expect(userPrompt).toContain("Test [tag] injection");
    expect(userPrompt).toContain("Body [tag] payload");

    // 用 72h 强制刷新但 AI 失败，应保留原先 24h 的 windowHours 与 report
    shouldFail = true;
    await expect(service.refresh({ trigger: "manual", windowHours: 72 })).rejects.toThrow(
      "timeout",
    );
    const failed72 = await service.getGlance();
    expect(failed72.state.status).toBe("error");
    expect(failed72.state.windowHours).toBe(24);
    expect(failed72.state.report?.overview).toBe("24h 快照");

    // 模拟 Worker 在 running 状态意外中止，超过 120 秒后读状态应降级为 error 且保留 report
    await repo.markRunning({
      windowHours: 24,
      windowMaxMessages: 50,
      windowStart: "2026-12-11T02:00:00.000Z",
      windowEnd: "2026-12-12T02:00:00.000Z",
      triggerReason: "manual",
      triggerMessageId: null,
      updatedAt: "2026-12-12T02:00:00.000Z",
    });
    currentNow = new Date("2026-12-12T02:02:05.000Z"); // 125s > 120s
    const recovered = await service.getGlance();
    expect(recovered.state.status).toBe("error");
    expect(recovered.state.lastError).toBeTruthy();
    expect(recovered.state.report?.overview).toBe("24h 快照");

    // 验证 listTodos 返回所有 open 待办 + 最多 50 条已关闭待办
    const ts = "2026-12-12T02:00:00.000Z";
    for (let i = 0; i < 3; i++) {
      sqlite
        .prepare(
          `INSERT INTO ai_glance_todos (id, fingerprint, title, detail, priority, due_at, status, first_seen_at, last_seen_at, updated_at)
           VALUES (?, ?, ?, '', 'medium', NULL, 'open', ?, ?, ?)`,
        )
        .run(`open-${i}`, `fp-open-${i}`, `Open ${i}`, ts, ts, ts);
    }
    for (let i = 0; i < 60; i++) {
      const doneTs = new Date(Date.parse(ts) + i * 1000).toISOString();
      sqlite
        .prepare(
          `INSERT INTO ai_glance_todos (id, fingerprint, title, detail, priority, due_at, status, first_seen_at, last_seen_at, completed_at, updated_at)
           VALUES (?, ?, ?, '', 'medium', NULL, 'done', ?, ?, ?, ?)`,
        )
        .run(`done-${i}`, `fp-done-${i}`, `Done ${i}`, doneTs, doneTs, doneTs, doneTs);
    }
    const bounded = await repo.listTodos();
    expect(bounded.filter((t) => t.status === "open")).toHaveLength(3);
    expect(bounded.filter((t) => t.status !== "open")).toHaveLength(50);
  });

  it("extractGlanceOutput 支持数字编号解析、去除异常前导标点、待办提升至重要区与三层严格互斥", () => {
    const mTax = makeMsg("tax-uuid-1", {
      action: "forward",
      category: "action_required",
      importance: "high",
      subject: "公司税务申报提醒",
    });
    const mReceipt = makeMsg("receipt-uuid-2", {
      action: "inbox",
      category: "transaction",
      importance: "normal",
      subject: "Anthropic 收据",
    });
    const mPromo = makeMsg("promo-uuid-3", {
      action: "inbox",
      category: "promotion",
      importance: "low",
      subject: "周末限时优惠",
    });
    const ordered = [mTax, mReceipt, mPromo];
    const byId = new Map(ordered.map((m) => [m.id, m]));

    const extracted = extractGlanceOutput(
      {
        response: JSON.stringify({
          overview: ":最近 24 小时收到 3 封未读，1 件税务事项需要尽快处理。",
          importantItems: [],
          normalItems: [
            {
              title: "公司税务申报",
              summary: "需要在月底前提交公司税务申报。",
              category: "action_required",
              messageIds: [1],
            },
            {
              title: "Anthropic 付款收据",
              summary: "10 美元消费收据。",
              category: "transaction",
              messageIds: ["#2"],
            },
            {
              title: "周末限时优惠",
              summary: "促销活动邮件。",
              category: "promotion",
              messageIds: [3],
            },
          ],
          lowPriorityGroups: [
            {
              category: "promotion",
              label: "促销推广",
              summary: "包含收据与促销通知。",
              messageIds: [2, 3],
            },
          ],
          todos: [
            {
              fingerprint: "tax-filing",
              title: "提交公司税务申报",
              detail: "月底前完成",
              priority: "high",
              dueAt: null,
              messageIds: [1],
            },
          ],
        }),
      },
      byId,
      ordered,
    );

    expect(extracted.report.overview).toBe("最近 24 小时收到 3 封未读，1 件税务事项需要尽快处理。");
    expect(extracted.report.importantItems).toHaveLength(1);
    expect(extracted.report.importantItems[0]).toMatchObject({
      title: "公司税务申报",
      urgency: "urgent",
      messageIds: ["tax-uuid-1"],
    });
    expect(extracted.report.normalItems.map((n) => n.messageIds)).toEqual([["receipt-uuid-2"]]);
    expect(extracted.report.lowPriorityGroups).toHaveLength(1);
    expect(extracted.report.lowPriorityGroups[0]?.messageIds).toEqual(["promo-uuid-3"]);
    expect(extracted.report.lowPriorityGroups[0]?.count).toBe(1);
    expect(extracted.todos[0]?.sourceMessageIds).toEqual(["tax-uuid-1"]);
  });
});
