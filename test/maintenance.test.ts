import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { D1MessageStore } from "../src/adapters/d1-store";
import type { MessageRecord } from "../src/domain/types";
import { D1GlanceRepository } from "../src/glance/repository";
import { silentLogger } from "../src/lib/logger";
import { runMaintenance } from "../src/pipeline/run-maintenance";

function createDb(): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync("migrations/0001_init.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0002_remove_digest_and_add_ai_glance.sql", "utf8"));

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
    const db = createDb();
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
