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
    sqlite.exec(readFileSync("migrations/0003_maintenance.sql", "utf8"));
    sqlite.exec(readFileSync("migrations/0004_message_follow_up.sql", "utf8"));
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
      sqlite.exec("SAVEPOINT d1_batch");
      try {
        for (const s of stmts) {
          const rawSql = (s as unknown as { __sql?: string }).__sql?.trim().toUpperCase() ?? "";
          const isSelect = rawSql.startsWith("SELECT") || rawSql.includes("RETURNING");
          out.push(isSelect ? await s.all<T>() : await s.run<T>());
        }
        sqlite.exec("RELEASE d1_batch");
      } catch (err) {
        sqlite.exec("ROLLBACK TO d1_batch; RELEASE d1_batch");
        throw err;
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

  it("只选取指定时间内的未读、未归档、未拦截、未延后的收件并受上限约束", async () => {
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

  it("自动汇总去重、没有未读邮件时短路、Todo 保留用户状态与错误降级", async () => {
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

    // 1. 没有未读邮件时不调用 AI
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
    expect(errored.state.lastError).toContain("超时");
    expect(errored.state.report?.importantItems).toHaveLength(1);
  });

  it("并发保护：较早消息触发的慢结果不会覆盖较新的快照", async () => {
    const { db } = createSqliteD1();
    const repo = new D1GlanceRepository(db);

    const gen1 = await repo.markRunning({
      previousGeneration: 0,
      sourceSignature: "gen1",
      windowHours: 24,
      windowMaxMessages: 50,
      windowStart: "2026-12-11T02:00:00.000Z",
      windowEnd: "2026-12-12T02:00:00.000Z",
      triggerReason: "email",
      triggerMessageId: "m1",
      updatedAt: "2026-12-12T02:00:00.000Z",
    });
    const gen2 = await repo.markRunning({
      previousGeneration: gen1,
      sourceSignature: "gen2",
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
      previousGeneration: failed72.state.generation,
      sourceSignature: "stale",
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
    sqlite.exec(`UPDATE ai_glance_todos SET source_message_ids_json = '["m-san"]'`);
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

  it("验证码邮件即使为 forward 也不进入需要跟进、不生成待办，并降级到可略过验证码分组", () => {
    const mOtp = makeMsg("otp-uuid-1", {
      action: "forward",
      category: "verification",
      importance: "high",
      subject: "你的临时 ChatGPT 登录代码",
      keyInfo: { verificationCode: "391236" },
    });
    const mTax = makeMsg("tax-uuid-2", {
      action: "forward",
      category: "action_required",
      importance: "high",
      subject: "公司税务申报提醒",
    });
    const ordered = [mOtp, mTax];
    const byId = new Map(ordered.map((m) => [m.id, m]));

    const extracted = extractGlanceOutput(
      {
        response: JSON.stringify({
          overview: "收到 1 封验证码和 1 件税务提醒。",
          importantItems: [
            {
              title: "ChatGPT 登录验证码",
              summary: "验证码 391236。",
              urgency: "urgent",
              tag: "验证码",
              messageIds: [1],
            },
            {
              title: "公司税务申报",
              summary: "需要月底前申报。",
              urgency: "urgent",
              tag: "待报税",
              messageIds: [2],
            },
          ],
          normalItems: [],
          lowPriorityGroups: [],
          todos: [
            {
              fingerprint: "chatgpt-otp",
              title: "输入验证码验证账户",
              detail: "输入验证码 391236",
              priority: "high",
              dueAt: null,
              messageIds: [1],
            },
            {
              fingerprint: "tax-filing",
              title: "提交公司税务申报",
              detail: "",
              priority: "high",
              dueAt: null,
              messageIds: [2],
            },
          ],
        }),
      },
      byId,
      ordered,
    );

    expect(extracted.report.importantItems.map((i) => i.messageIds)).toEqual([["tax-uuid-2"]]);
    expect(extracted.todos.map((t) => t.fingerprint)).toEqual(["tax-filing"]);
    expect(extracted.report.lowPriorityGroups).toEqual([
      {
        category: "verification",
        label: "验证码",
        count: 1,
        summary: "一次性登录验证码或临时代码，无需跟进。",
        messageIds: ["otp-uuid-1"],
      },
    ]);
  });
});

const now = new Date("2026-12-12T02:00:00.000Z");
const config = { enabled: true, windowHours: 24, maxMessages: 50 };
function setupGlance(run: AiRunner["run"]) {
  const { db, sqlite } = createSqliteD1();
  const repo = new D1GlanceRepository(db);
  const service = new GlanceService({
    repo,
    ai: { run },
    model: "test",
    timezone: "UTC",
    gateway: null,
    config,
    logger: silentLogger,
    now: () => now,
  });
  return {
    service,
    repo,
    sqlite,
    store: new D1MessageStore(db),
    mailbox: new D1MailboxRepository(db),
  };
}

describe("速览与待办的并发和来源校验", () => {
  it("模型漏列、空摘要和旧的跟进标签均以邮件的实际跟进状态为准", async () => {
    const messages = [
      makeMsg("focus", { action: "forward", followUp: "none" }),
      makeMsg("cleared", { category: "action_required", followUp: "none" }),
      makeMsg("done", { category: "action_required", followUp: "done" }),
      makeMsg("pending", { category: "action_required", followUp: "pending" }),
      makeMsg("paid", { followUp: "done" }),
      makeMsg("alert", { followUp: "none" }),
    ];
    const { service, store } = setupGlance(async () => ({
      overview: "六封未读",
      importantItems: [
        { title: "已移除", summary: "申请", tag: "需跟进", messageIds: ["cleared"] },
        { title: "无摘要", summary: "", messageIds: ["done"] },
        {
          title: "账单",
          summary: "本月账单",
          tag: "需付款",
          urgency: "urgent",
          messageIds: ["paid"],
        },
        {
          title: "登录",
          summary: "异地登录",
          tag: "安全提醒",
          urgency: "urgent",
          messageIds: ["alert"],
        },
      ],
    }));
    for (const message of messages) await store.save(message);
    const { report } = (await service.refresh({ trigger: "manual" })).state;
    expect.assert(report);
    const items = new Map(report.importantItems.map((item) => [item.messageIds[0], item]));
    for (const id of ["focus", "cleared", "done", "paid"]) {
      expect(items.get(id)).toMatchObject({ tag: "重点邮件", urgency: "info" });
    }
    expect(items.get("pending")).toMatchObject({ tag: "待跟进", urgency: "action" });
    expect(items.get("alert")).toMatchObject({ tag: "安全提醒", urgency: "urgent" });
    expect(report.overview).toBe("六封未读");
  });

  it("多封来源均完成后速览移除紧急动作标签，部分完成和重新跟进时仍保留提示", async () => {
    const { service, store, mailbox } = setupGlance(async () => ({
      overview: "两封账单",
      importantItems: [
        {
          title: "账单",
          summary: "本月账单",
          tag: "需付款",
          urgency: "urgent",
          messageIds: ["a", "b"],
        },
      ],
      todos: [{ title: "核对账单", fingerprint: "bills", messageIds: ["a", "b"] }],
    }));
    for (const id of ["a", "b"]) await store.save(makeMsg(id, { followUp: "pending" }));
    const first = await service.refresh({ trigger: "manual" });
    const urgent = { tag: "需付款", urgency: "urgent" };
    expect(first.state.report?.importantItems[0]).toMatchObject(urgent);
    await mailbox.patch("a", { followUp: "done" }, now);
    expect((await service.getGlance()).state.report?.importantItems[0]).toMatchObject(urgent);
    await mailbox.patch("b", { followUp: "done" }, now);
    const completed = await service.getGlance();
    expect(completed.state.generation).toBe(first.state.generation);
    expect(completed.state.report?.importantItems[0]).toMatchObject({
      tag: "重点邮件",
      urgency: "info",
    });
    expect(completed.todos[0]?.status).toBe("open");
    await mailbox.patch("a", { followUp: "pending" }, now);
    expect((await service.getGlance()).state.report?.importantItems[0]).toMatchObject(urgent);
  });

  it("整组已完成期间重新整理速览，重新跟进时仍能恢复原标签和紧急度", async () => {
    const urgent = { tag: "需付款", urgency: "urgent" };
    const completed = { tag: "重点邮件", urgency: "info" };
    const { service, store, repo, mailbox } = setupGlance(async () => ({
      overview: "两封账单需要尽快处理。",
      importantItems: [{ title: "账单", summary: "本月账单", ...urgent, messageIds: ["a", "b"] }],
    }));
    for (const id of ["a", "b"]) await store.save(makeMsg(id, { followUp: "pending" }));
    await service.refresh({ trigger: "manual" });
    await mailbox.batch(["a", "b"], "complete_follow_up", now);
    const refreshed = await service.refresh({ trigger: "manual", force: true });
    expect(refreshed.state.report?.importantItems[0]).toMatchObject(completed);
    expect(refreshed.state.report?.overview).toBe("");
    expect((await repo.getState())?.report?.importantItems[0]).toMatchObject(urgent);
    await mailbox.patch("a", { followUp: "pending" }, now);
    const reopened = await service.getGlance();
    expect(reopened.state.generation).toBe(refreshed.state.generation);
    expect(reopened.state.report?.importantItems[0]).toMatchObject(urgent);

    // 窗口内出现新邮件，原分组仍完整时也必须应用实时状态。
    await store.save(makeMsg("extra"));
    await mailbox.patch("a", { followUp: "done" }, now);
    expect((await service.getGlance()).state.report?.importantItems[0]).toMatchObject(completed);
  });

  it.each([
    ["账单需尽快处理。", ""],
    ["帳單需要盡快處理。", ""],
    ["账单已确认，无需处理。", "账单已确认，无需处理。"],
    ["账单不需要尽快处理。", "账单不需要尽快处理。"],
    ["已付款，不再需要处理。", "已付款，不再需要处理。"],
    ["没有待处理的账单。", "没有待处理的账单。"],
    ["帳單已確認，無需跟進。", "帳單已確認，無需跟進。"],
  ])("完成跟进后按概览原意隐藏过时提示「%s」", async (overview, expected) => {
    const { service, store } = setupGlance(async () => ({
      overview,
      importantItems: [{ title: "账单", summary: "上月账单", messageIds: ["bill"] }],
    }));
    await store.save(makeMsg("bill", { followUp: "done" }));
    const { state } = await service.refresh({ trigger: "manual" });
    expect(state.report?.overview).toBe(expected);
  });

  it("复用旧快照时完成、移除和重新跟进立即生效，单封与多封待办仍可独立操作", async () => {
    const { service, store, repo, mailbox, sqlite } = setupGlance(async () => ({
      overview: "有一封需要跟进。",
      importantItems: [
        { title: "邀请", summary: "邀请参加会议", tag: "需跟进", messageIds: ["a"] },
      ],
      todos: [
        { title: "确认时间", fingerprint: "time", messageIds: ["a"] },
        { title: "核对参会人", fingerprint: "list", messageIds: ["a", "b"] },
      ],
    }));
    await store.save(makeMsg("a", { category: "action_required", followUp: "pending" }));
    await store.save(makeMsg("b", { followUp: "pending" }));
    const first = await service.refresh({ trigger: "manual" });
    expect(first.state.report?.importantItems[0]?.tag).toBe("待跟进");
    sqlite.exec(
      "UPDATE ai_glance_state SET report_json = json_set(report_json, '$.importantItems[0].tag', '需跟进')",
    );
    await mailbox.patch("a", { followUp: "done" }, now);
    const completed = await service.getGlance();
    expect(completed.state.generation).toBe(first.state.generation);
    expect(completed.state.report?.overview).toBe("");
    expect(completed.state.report?.importantItems[0]).toMatchObject({
      title: "邀请",
      tag: "重点邮件",
      urgency: "info",
    });
    expect(completed.state.report?.importantItems[1]?.tag).toBe("待跟进");
    expect(completed.todos.map((todo) => todo.status)).toEqual(["open", "open"]);
    const shared = completed.todos.find((todo) => todo.fingerprint === "list");
    expect(shared?.sourceMessageIds).toEqual(["a", "b"]);
    await repo.patchTodo(shared?.id ?? "", "done", now);
    expect((await mailbox.get("b"))?.followUp).toBe("pending");
    await mailbox.patch("a", { followUp: "none" }, now);
    expect((await service.getGlance()).state.report?.importantItems[0]?.tag).toBe("重点邮件");
    await mailbox.patch("a", { followUp: "pending" }, now);
    const reopened = await service.getGlance();
    expect(reopened.state.report?.importantItems[0]?.tag).toBe("待跟进");
    expect(reopened.todos.find((todo) => todo.id === shared?.id)?.status).toBe("done");
  });

  it("并发到达的相同邮件只调用一次模型，新邮件抢先完成后旧结果不能写入待办", async () => {
    let signalStart!: () => void;
    let finish!: (value: unknown) => void;
    const started = new Promise<void>((resolve) => {
      signalStart = resolve;
    });
    const slow = new Promise<unknown>((resolve) => {
      finish = resolve;
    });
    let calls = 0;
    const { service, store, repo } = setupGlance(async () => {
      if (++calls === 1) {
        signalStart();
        return slow;
      }
      return {
        overview: "最新",
        todos: [{ title: "新待办", fingerprint: "new", messageIds: [1] }],
      };
    });
    await store.save(makeMsg("a"));
    const first = service.refresh({ trigger: "email" });
    const next = service.refresh({ trigger: "email" });
    await started;
    expect((await Promise.race([first, next])).state.status).toBe("running");
    expect(calls).toBe(1);
    await store.save(makeMsg("b"));
    const latest = await service.refresh({ trigger: "email" });
    expect(latest.state.generation).toBe(2);
    finish({ overview: "旧结果", todos: [{ title: "过时", fingerprint: "old", messageIds: [1] }] });
    await Promise.all([first, next]);
    await repo.saveError({ generation: 1, error: "过时错误", updatedAt: now.toISOString() });
    expect((await repo.listTodos()).map((t) => t.title)).toEqual(["新待办"]);
    expect((await repo.getState())?.report?.overview).toBe("最新");
    expect(calls).toBe(2);
  });

  it("最新邮件已读后可重新整理，概览和详情都能从中断中恢复", async () => {
    const { service, store, repo, mailbox, sqlite } = setupGlance(async () => ({
      overview: "待回复",
      importantItems: [{ title: "请回复", summary: "回复邀请", messageIds: [1] }],
    }));
    await store.save(makeMsg("old"));
    await store.save(makeMsg("new", { receivedAt: "2026-12-12T01:59:00.000Z" }));
    await store.save(makeMsg("future", { receivedAt: "2026-12-12T02:00:01.000Z" }));
    const first = await service.refresh({ trigger: "email" });
    expect(first.state.sourceCount).toBe(2);
    await mailbox.patch("new", { isRead: true }, now);
    expect((await repo.summary({ ...config, now })).importantCount).toBe(0);
    expect((await service.getGlance()).state.report?.overview).toBe("");
    const updated = await service.refresh({ trigger: "email" });
    expect(updated.state).toMatchObject({ status: "ready", sourceCount: 1 });
    expect(updated.state.report?.importantItems[0]?.messageIds).toEqual(["old"]);
    sqlite.exec(
      "UPDATE ai_glance_state SET status='running', updated_at='2026-12-12T01:58:00.000Z'",
    );
    expect((await service.getGlance()).state.status).toBe("error");
    expect((await repo.summary({ ...config, now })).status).toBe("error");
    expect((await service.refresh({ trigger: "email" })).state.status).toBe("ready");
    await mailbox.patch("old", { archived: true }, now);
    expect((await service.getGlance()).state.sourceCount).toBe(0);
    await service.refresh({ trigger: "email" });
    await mailbox.patch("old", { archived: false }, now);
    expect((await service.getGlance()).state.sourceCount).toBe(1);
  });

  it("只有验证码时跳过模型，历史和混合验证码待办不能展示、操作或标记来源已读", async () => {
    let called = false;
    const { service, store, repo, mailbox, sqlite } = setupGlance(async () => {
      called = true;
      return {};
    });
    await store.save(makeMsg("otp", { category: "verification", action: "forward" }));
    const result = await service.refresh({ trigger: "manual" });
    expect(result.state.report?.lowPriorityGroups[0]?.messageIds).toEqual(["otp"]);
    expect(called).toBe(false);
    await store.save(makeMsg("other"));
    sqlite.exec(`INSERT INTO ai_glance_todos (id, fingerprint, title, priority, status, source_message_ids_json, first_seen_at, last_seen_at, updated_at)
      VALUES ('bad', 'otp', '输入代码', 'high','open','["other","otp"]','t','t','t');
      UPDATE ai_glance_state SET report_json = '{"overview":"旧报告","importantItems":[{"title":"登录","summary":"验证码","messageIds":["otp"]}],"normalItems":[],"lowPriorityGroups":[]}'`);
    expect(await repo.listTodos()).toEqual([]);
    expect(await repo.patchTodo("bad", "done", now, true)).toBeNull();
    expect((await mailbox.get("otp"))?.isRead).toBe(false);
    expect((await mailbox.get("other"))?.isRead).toBe(false);
    expect((await service.getGlance()).state.report?.importantItems).toEqual([]);
    expect(await repo.summary({ ...config, now })).toMatchObject({
      openTodos: 0,
      importantCount: 0,
    });
  });

  it("重算和重复点击不会改写已忽略待办、关闭时间或已读数量", async () => {
    const { service, store, repo, mailbox } = setupGlance(async () => ({
      overview: "新邮件",
      todos: [{ fingerprint: "respond", title: "回复", messageIds: [1] }],
    }));
    await store.save(makeMsg("a"));
    const first = await service.refresh({ trigger: "manual" });
    const id = first.todos[0]?.id ?? "";
    expect((await repo.patchTodo(id, "dismissed", now, true))?.markedReadCount).toBe(1);
    const later = new Date(now.getTime() + 1000);
    expect(await repo.patchTodo(id, "dismissed", later, true)).toMatchObject({
      markedReadCount: 0,
      todo: { completedAt: now.toISOString() },
    });
    await mailbox.patch("a", { isRead: false }, later);
    await repo.mergeTodos(
      [
        {
          title: "回复",
          detail: "",
          priority: "medium",
          sourceThreadIds: [],
          sourceMessageIds: ["a"],
          dueAt: null,
          fingerprint: "different",
        },
      ],
      later,
    );
    const refreshed = await service.refresh({ trigger: "manual", force: true });
    expect(refreshed.todos.map((t) => t.status)).toEqual(["dismissed"]);
    expect((await repo.patchTodo(id, "open", later))?.todo.completedAt).toBeNull();
    await mailbox.batch(["a"], "delete", later);
    const after = await service.getGlance();
    expect(after.todos).toEqual([]);
    expect(after.sources).toEqual({});
    expect(after.state.report?.importantItems).toEqual([]);
  });

  it("相同标题和来源的已完成待办不会因指纹和引用顺序改变而重建", async () => {
    let step = 0;
    const { service, store, repo } = setupGlance(async () => ({
      overview: "两封未读",
      todos: [
        { fingerprint: `reply-${++step}`, title: "回复", messageIds: step === 1 ? [1, 2] : [2, 1] },
      ],
    }));
    await store.save(makeMsg("a"));
    await store.save(makeMsg("b"));
    const first = await service.refresh({ trigger: "manual" });
    const id = first.todos[0]?.id ?? "";
    await repo.patchTodo(id, "done", now);
    const refreshed = await service.refresh({ trigger: "manual", force: true });
    expect(refreshed.todos).toMatchObject([{ id, status: "done" }]);
  });

  it("某一条待办写入失败，事务回滚并保留上一份速览", async () => {
    let step = 0;
    const { service, store, repo, sqlite } = setupGlance(async () =>
      ++step === 1
        ? { overview: "上一份" }
        : {
            overview: "第二份",
            todos: [
              { title: "确认", fingerprint: "a", messageIds: [1] },
              { title: "回复", fingerprint: "b", messageIds: [1] },
            ],
          },
    );
    await store.save(makeMsg("a"));
    await service.refresh({ trigger: "manual" });
    sqlite.exec(
      "CREATE TRIGGER fail_todo BEFORE INSERT ON ai_glance_todos WHEN NEW.fingerprint = 'b' BEGIN SELECT RAISE(ABORT, 'failed insert'); END",
    );
    await expect(service.refresh({ trigger: "manual", force: true })).rejects.toThrow(
      "failed insert",
    );
    expect((await repo.getState())?.report?.overview).toBe("上一份");
    expect(await repo.listTodos()).toEqual([]);
    expect((await service.getGlance()).state.lastError).not.toContain("failed insert");
  });

  it("只丢弃异常条目，拆分混合分组，合并重复分类并提升只有待办引用的邮件", () => {
    const messages = [
      makeMsg("otp", { category: "verification" }),
      makeMsg("tax", { category: "action_required" }),
      makeMsg("other"),
      makeMsg("ad1", { category: "promotion" }),
      makeMsg("ad2", { category: "promotion" }),
      makeMsg("reply"),
    ];
    const result = extractGlanceOutput(
      {
        choices: [
          {
            message: {
              content:
                "```json\n" +
                JSON.stringify({
                  overview: "， —： 六封未读",
                  importantItems: [
                    { title: "输入代码", summary: "混合验证码", messageIds: [1, "m2"] },
                  ],
                  normalItems: [
                    null,
                    { title: "正常", summary: "通知", messageIds: [3, {}, null, 1.5] },
                    { title: "重复", summary: "重复", messageIds: ["#3"] },
                  ],
                  lowPriorityGroups: [
                    { category: "promotion", summary: "甲", messageIds: [4, 6] },
                    { category: "promotion", summary: "乙", messageIds: [4, 5] },
                  ],
                  todos: [
                    { title: "输入验证码", messageIds: [1, 2] },
                    { title: "回复来信", messageIds: ["#6"], fingerprint: "reply" },
                    { title: "回复来信", messageIds: ["#6"], fingerprint: "reply" },
                  ],
                }) +
                "\n```",
            },
          },
        ],
      },
      new Map(messages.map((m) => [m.id, m])),
      messages,
    );
    expect(result.report.overview).toBe("六封未读");
    expect(result.todos.map((t) => t.title)).toEqual(["回复来信"]);
    expect(result.report.importantItems.flatMap((i) => i.messageIds)).toEqual(["tax", "reply"]);
    expect(result.report.normalItems.map((i) => i.title)).toEqual(["正常"]);
    expect(result.report.lowPriorityGroups.map((g) => g.messageIds)).toEqual([
      ["ad1", "ad2"],
      ["otp"],
    ]);
    expect(JSON.stringify(result)).not.toContain("输入代码");
    expect(() => extractGlanceOutput({ overview: "： —" }, new Map())).toThrow();
  });
});

it("合并摘要的部分来源已删，保留其余需处理的邮件，去掉旧标题、金额和摘要", async () => {
  const { store, service, mailbox } = setupGlance(async () => ({
    overview: "敏感事项",
    importantItems: [{ title: "敏感标题", summary: "敏感摘要", messageIds: [1, 2] }],
  }));
  await store.save(makeMsg("secret", { keyInfo: { amount: "$123" } }));
  await store.save(makeMsg("keep"));
  await service.refresh({ trigger: "manual" });
  await mailbox.batch(["secret"], "delete", now);
  const result = await service.getGlance();
  expect(result.state.report?.importantItems[0]?.messageIds).toEqual(["keep"]);
  expect(result.state.report?.importantItems[0]).toMatchObject({
    tag: "重点邮件",
    urgency: "info",
  });
  expect(JSON.stringify(result)).not.toMatch(/敏感|\$123|secret/);
});

it("旧待办滑出当前时间窗后，同线程新回复到达时仍会把旧待办传给模型去重", async () => {
  const { db } = createSqliteD1();
  const isolatedStore = new D1MessageStore(db);
  const isolatedRepo = new D1GlanceRepository(db);
  const isolatedPrompts: string[] = [];
  const isolatedService = new GlanceService({
    repo: isolatedRepo,
    ai: {
      async run(_model, input) {
        const msgs = (input as { messages?: Array<{ role: string; content: string }> }).messages;
        isolatedPrompts.push(msgs?.find((m) => m.role === "user")?.content ?? "");
        return { overview: "最新回复" };
      },
    },
    model: "test",
    timezone: "UTC",
    gateway: null,
    config,
    logger: silentLogger,
    now: () => now,
  });
  await isolatedStore.save(
    makeMsg("yesterday-msg", {
      threadId: "thread-shared",
      receivedAt: "2026-12-10T01:00:00.000Z",
      isRead: true,
    }),
  );
  await isolatedRepo.mergeTodos(
    [
      {
        fingerprint: "yesterday-fp",
        title: "昨天开启的线程待办",
        detail: "",
        priority: "high",
        dueAt: null,
        sourceMessageIds: ["yesterday-msg"],
        sourceThreadIds: ["thread-shared"],
      },
    ],
    new Date("2026-12-10T02:00:00.000Z"),
  );
  await isolatedStore.save(
    makeMsg("today-reply", {
      threadId: "thread-shared",
      receivedAt: "2026-12-12T01:30:00.000Z",
      isRead: false,
    }),
  );
  await isolatedService.refresh({ trigger: "manual" });
  expect(isolatedPrompts[0]).toContain("fp=yesterday-fp | status=open | title=昨天开启的线程待办");
});
