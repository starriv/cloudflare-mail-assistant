import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { D1MessageStore, softDeleteMessages } from "../src/adapters/d1-store";
import { R2RawReader } from "../src/adapters/r2-archive";
import { createMaintenanceDeps } from "../src/container";
import type { MessageRecord } from "../src/domain/types";
import { D1GlanceRepository } from "../src/glance/repository";
import { silentLogger } from "../src/lib/logger";
import { runMaintenance } from "../src/pipeline/run-maintenance";

function createDb(withV3 = true): { db: D1Database; sqlite: DatabaseSync } {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync("migrations/0001_init.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0002_remove_digest_and_add_ai_glance.sql", "utf8"));
  if (withV3) {
    sqlite.exec(readFileSync("migrations/0003_maintenance.sql", "utf8"));
    sqlite.exec(readFileSync("migrations/0004_message_follow_up.sql", "utf8"));
  }

  const makeStmt = (sql: string, bound: SQLInputValue[] = []): D1PreparedStatement => {
    const stmt: Partial<D1PreparedStatement> & { __sql?: string } = {
      __sql: sql,
      bind: (...values: unknown[]) => makeStmt(sql, values as SQLInputValue[]),
      async all<T = Record<string, unknown>>() {
        return {
          results: sqlite.prepare(sql).all(...bound) as unknown as T[],
          success: true,
          meta: {},
        } as unknown as D1Result<T>;
      },
      async first<T = unknown>() {
        return (sqlite.prepare(sql).get(...bound) ?? null) as T | null;
      },
      async run<T = Record<string, unknown>>() {
        const info = sqlite.prepare(sql).run(...bound);
        return {
          results: [],
          success: true,
          meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) },
        } as unknown as D1Result<T>;
      },
    };
    return stmt as D1PreparedStatement;
  };

  return {
    sqlite,
    db: {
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
    } as unknown as D1Database,
  };
}

function makeRecord(id: string, over: Partial<MessageRecord> = {}): MessageRecord {
  return {
    id,
    receivedAt: "2026-10-01T00:00:00.000Z",
    messageId: null,
    fromAddress: "a@example.com",
    fromName: "A",
    toAddress: "me@example.com",
    subject: id,
    category: "notification",
    importance: "normal",
    confidence: 0.9,
    summary: "摘要",
    keyInfo: {},
    action: "inbox",
    decisionSource: "ai",
    decisionReason: "归入普通收件",
    auth: { spf: "pass", dkim: "pass", dmarc: "pass", authservId: null },
    classifierTrace: null,
    senderRuleId: null,
    rawKey: `2026/10/01/${id}.eml`,
    ...over,
  };
}

describe("runMaintenance", () => {
  it("按保留天数清理过期邮件、R2 原文与已结束的旧待办，保留未完成待办与标星邮件", async () => {
    const { db } = createDb();
    const store = new D1MessageStore(db);
    const glanceRepo = new D1GlanceRepository(db);
    const deletedKeys: string[] = [];

    await store.save(makeRecord("expired-inbox"));
    await store.save(makeRecord("expired-starred", { isStarred: true }));
    await store.save(makeRecord("fresh-inbox", { receivedAt: "2026-12-10T00:00:00.000Z" }));

    await glanceRepo.mergeTodos(
      [
        {
          fingerprint: "old-done",
          title: "已完成的旧待办",
          detail: "",
          priority: "medium",
          dueAt: null,
          sourceMessageIds: ["expired-inbox"],
          sourceThreadIds: [],
        },
        {
          fingerprint: "old-open",
          title: "仍未处理的待办",
          detail: "",
          priority: "high",
          dueAt: null,
          sourceMessageIds: ["fresh-inbox"],
          sourceThreadIds: [],
        },
      ],
      new Date("2026-10-01T00:00:00.000Z"),
    );
    const todos = await glanceRepo.listTodos();
    const doneTodo = todos.find((t) => t.fingerprint === "old-done");
    if (doneTodo) {
      await glanceRepo.patchTodo(doneTodo.id, "done", new Date("2026-10-02T00:00:00.000Z"));
    }

    const res = await runMaintenance({
      config: { retentionDays: 30 },
      store,
      rawStorage: {
        async delete(keys) {
          deletedKeys.push(...keys);
        },
      },
      purgeGlanceTodosBefore: (cutoff) => glanceRepo.purgeTodosBefore(cutoff),
      logger: silentLogger,
      now: () => new Date("2026-12-12T00:00:00.000Z"),
    });

    expect(res.purged).toBe(1);
    expect(res.purgedTodos).toBe(1);
    expect(deletedKeys).toEqual(["2026/10/01/expired-inbox.eml"]);
    expect((await glanceRepo.listTodos()).map((t) => t.fingerprint)).toEqual(["old-open"]);
  });
});

describe("清理失败与重试", () => {
  const now = () => new Date("2026-12-12T00:00:00.000Z");

  it("已有设置损坏或读取失败时不按默认天数清理", async () => {
    const { db } = createDb();
    const env = {
      DB: db,
      DESTINATION_ADDRESS: "me@example.com",
      SENDER_ADDRESS: "sender@example.com",
      RETENTION_DAYS: "45",
    } as unknown as Env;
    expect((await createMaintenanceDeps(env, silentLogger)).config.retentionDays).toBe(45);
    await db.prepare("INSERT INTO policies VALUES ('settings', '{}', 'test', 't')").run();
    await expect(createMaintenanceDeps(env, silentLogger)).rejects.toThrow("保留天数");
    await db.prepare("UPDATE policies SET data = ?").bind('{"retentionDays":0}').run();
    await expect(createMaintenanceDeps(env, silentLogger)).rejects.toThrow("配置无效");
    await db.prepare("DROP TABLE policies").run();
    await expect(createMaintenanceDeps(env, silentLogger)).rejects.toThrow();
  });

  it("按同一时刻处理保留边界，保护草稿附件，失败的原文和附件只在下次重试", async () => {
    const { db } = createDb();
    const store = new D1MessageStore(db);
    await store.save(makeRecord("expired"));
    await store.save(makeRecord("sent", { direction: "outbound", action: "sent" }));
    await store.save(makeRecord("cutoff", { receivedAt: "2026-11-12T00:00:00.000Z" }));
    for (const id of ["referenced", "orphan", "recent"]) {
      await db
        .prepare("INSERT INTO uploaded_attachments VALUES (?, 'x', 'text/plain', 8, ?, ?)")
        .bind(
          id,
          `uploads/${id}`,
          id === "recent" ? now().toISOString() : "2026-09-01T01:00:00.000Z",
        )
        .run();
    }
    await db
      .prepare(
        "INSERT INTO drafts(id, attachments_json, created_at, updated_at) VALUES ('d', ?, 't', 't')",
      )
      .bind('[{"id":"referenced"}]')
      .run();
    const calls: string[][] = [];
    const run = () =>
      runMaintenance({
        config: { retentionDays: 30 },
        store,
        now,
        logger: silentLogger,
        rawStorage: {
          async delete(keys) {
            calls.push(keys);
            if (calls.length === 1) throw new Error("R2 unavailable");
          },
        },
      });
    expect((await run()).purged).toBe(1);
    expect(
      (await db.prepare("SELECT deleted_at FROM messages WHERE id='expired'").first())?.deleted_at,
    ).toBe(now().toISOString());
    expect(
      (await db.prepare("SELECT id FROM uploaded_attachments ORDER BY id").all()).results,
    ).toEqual([{ id: "recent" }, { id: "referenced" }]);
    expect((await run()).purged).toBe(0);
    await run();
    const keys = ["2026/10/01/expired.eml", "uploads/orphan"];
    expect(calls).toEqual([keys, keys]);
    expect(await store.pendingRawDeletes("")).toEqual([]);
  });

  it("超过 1000 个对象分批删除，首批失败不阻塞下一批", async () => {
    const { db } = createDb();
    const store = new D1MessageStore(db);
    await db
      .prepare(`WITH RECURSIVE ids(i) AS (
      SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i < 1001
    ) INSERT INTO pending_raw_deletes SELECT 'key-' || i FROM ids`)
      .run();
    const counts: number[] = [];
    await runMaintenance({
      config: { retentionDays: 30 },
      store,
      now,
      logger: silentLogger,
      rawStorage: {
        async delete(keys) {
          counts.push(keys.length);
          if (counts.length === 1) throw new Error("unavailable");
        },
      },
    });
    expect(counts).toEqual([1000, 1]);
    expect(await store.pendingRawDeletes("")).toHaveLength(1000);
  });

  it("手工删除已确认的对象不会再次执行", async () => {
    const { db } = createDb();
    const store = new D1MessageStore(db);
    await store.save(makeRecord("old"));
    const { rawKeys } = await softDeleteMessages(db, ["old"], now());
    expect(rawKeys).toHaveLength(1);
    expect(await store.pendingRawDeletes("")).toEqual(rawKeys);
    const raw = new R2RawReader({ delete: async () => {} } as unknown as R2Bucket, db);
    await raw.delete(rawKeys);
    expect(await store.pendingRawDeletes("")).toEqual([]);
  });

  it("0003 迁移一次性清除纯验证码待办并保留混合或正常待办", async () => {
    const { sqlite } = createDb(false);
    sqlite.exec(`
      INSERT INTO messages (id, received_at, from_address, to_address, subject, category, action, decision_source, decision_reason, deleted_at)
      VALUES ('otp-deleted','t','a','b','1','verification','forward','ai','','2026-12-10T00:00:00.000Z'),
             ('task-msg','t','a','b','2','action_required','forward','ai','',NULL);
      INSERT INTO ai_glance_todos (id, fingerprint, title, priority, status, source_message_ids_json, first_seen_at, last_seen_at, updated_at) VALUES
        ('todo-otp', 'otp-only', '输入验证码验证账户', 'high', 'dismissed', '["otp-deleted"]', '2026-12-10T00:00:00.000Z', '2026-12-10T00:00:00.000Z', '2026-12-10T00:00:00.000Z'),
        ('todo-mixed', 'mixed', '处理任务并顺带看码', 'high', 'open', '["otp-deleted","task-msg"]', '2026-12-10T00:00:00.000Z', '2026-12-10T00:00:00.000Z', '2026-12-10T00:00:00.000Z'),
        ('todo-normal', 'normal', '处理公司事务', 'medium', 'open', '["task-msg"]', '2026-12-10T00:00:00.000Z', '2026-12-10T00:00:00.000Z', '2026-12-10T00:00:00.000Z');
    `);

    sqlite.exec(readFileSync("migrations/0003_maintenance.sql", "utf8"));

    const rows = sqlite.prepare("SELECT id FROM ai_glance_todos ORDER BY id").all() as {
      id: string;
    }[];
    expect(rows.map((r) => r.id)).toEqual(["todo-mixed", "todo-normal"]);
  });

  it("按保留期清理来源全部失效的未完成待办，未到期及仍有有效来源的混合记录保留", async () => {
    const { db, sqlite } = createDb();
    const store = new D1MessageStore(db);
    const glanceRepo = new D1GlanceRepository(db);

    await store.save(makeRecord("soft-deleted-1", { deletedAt: "2026-10-01T00:00:00.000Z" }));
    await store.save(makeRecord("soft-deleted-2", { deletedAt: "2026-12-01T00:00:00.000Z" }));
    await store.save(makeRecord("otp-msg", { category: "verification", action: "forward" }));
    await store.save(
      makeRecord("valid-msg", {
        category: "action_required",
        action: "forward",
        receivedAt: "2026-10-01T00:00:00.000Z",
      }),
    );

    sqlite.exec(`
      INSERT INTO ai_glance_todos (id, fingerprint, title, priority, status, source_message_ids_json, first_seen_at, last_seen_at, updated_at) VALUES
        ('expired-invalid', 'exp-inv', '来源已全删且过保留期', 'medium', 'open', '["soft-deleted-1"]', '2026-10-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z'),
        ('fresh-invalid', 'fr-inv', '来源已全删但未到期', 'medium', 'open', '["soft-deleted-2"]', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z'),
        ('expired-mixed', 'exp-mix', '混合来源仍有有效来信', 'high', 'open', '["otp-msg","valid-msg"]', '2026-10-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z');
    `);

    const cutoff = new Date("2026-11-12T00:00:00.000Z");
    const purged = await glanceRepo.purgeTodosBefore(cutoff);
    expect(purged).toBe(1);

    const remaining = sqlite.prepare("SELECT id FROM ai_glance_todos ORDER BY id").all() as {
      id: string;
    }[];
    expect(remaining.map((r) => r.id)).toEqual(["expired-mixed", "fresh-invalid"]);
  });
});
