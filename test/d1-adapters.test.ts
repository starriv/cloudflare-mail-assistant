import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { D1DashboardRepository } from "../src/adapters/d1-dashboard";
import { D1PolicyStore } from "../src/adapters/d1-policy-store";
import { D1MessageStore } from "../src/adapters/d1-store";
import type { MessageRecord } from "../src/domain/types";

function createSqliteD1(): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of [
    "migrations/0001_init.sql",
    "migrations/0002_classifier_trace.sql",
    "migrations/0003_policy_versions.sql",
  ]) {
    sqlite.exec(readFileSync(file, "utf8"));
  }

  const makeStmt = (sql: string, bound: SQLInputValue[] = []): D1PreparedStatement => {
    const stmt: Partial<D1PreparedStatement> = {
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

  return {
    prepare: (sql: string) => makeStmt(sql),
    async batch<T = unknown>(stmts: D1PreparedStatement[]) {
      const out: D1Result<T>[] = [];
      for (const s of stmts) out.push(await s.all<T>());
      return out;
    },
  } as unknown as D1Database;
}

function makeRecord(id: string, over: Partial<MessageRecord> = {}): MessageRecord {
  return {
    id,
    receivedAt: "2026-11-30T08:00:00.000Z",
    messageId: `<${id}@example.com>`,
    fromAddress: "sender@example.com",
    fromName: "Sender",
    toAddress: "me@mydomain.com",
    subject: `Subject ${id}`,
    category: "notification",
    importance: "normal",
    confidence: 0.9,
    summary: "摘要",
    keyInfo: {},
    action: "digest",
    decisionSource: "ai",
    decisionReason: "分类设为收进日报",
    auth: { spf: "pass", dkim: "pass", dmarc: "pass", authservId: "mx.cloudflare.net" },
    classifierTrace: null,
    rawKey: `2026/11/30/${id}.eml`,
    digestedAt: null,
    settingsVersion: 1,
    rulesVersion: 1,
    senderRuleId: null,
    ...over,
  };
}

describe("D1 adapters (real SQLite)", () => {
  it("日报队列 pending 只统计真正的待看邮件（action = digest），排除已即时推送和隔离", async () => {
    const db = createSqliteD1();
    const store = new D1MessageStore(db);
    const repo = new D1DashboardRepository(db);

    await store.save(makeRecord("f1", { action: "forward" }));
    await store.save(makeRecord("q1", { action: "quarantine" }));
    await store.save(makeRecord("d1", { action: "digest" }));
    await store.save(
      makeRecord("d2", { action: "digest", digestedAt: "2026-11-30T09:00:00.000Z" }),
    );

    const stats = await repo.stats(new Date("2026-11-29T00:00:00.000Z"), 480);
    expect(stats.total).toBe(4);
    expect(stats.queue.pending).toBe(1);
    expect(stats.queue.lastDigestAt).toBe("2026-11-30T09:00:00.000Z");
  });

  it("markDigested 支持超过 100 条的分块批量更新，且 purgeBefore 只删已汇总过期记录", async () => {
    const db = createSqliteD1();
    const store = new D1MessageStore(db);

    for (let i = 0; i < 120; i++) {
      await store.save(
        makeRecord(`m-${i}`, {
          receivedAt: `2026-10-01T00:00:${String(i % 60).padStart(2, "0")}.000Z`,
        }),
      );
    }
    await store.save(makeRecord("keep-undigested", { receivedAt: "2026-10-01T00:00:00.000Z" }));

    const ids = Array.from({ length: 120 }, (_, i) => `m-${i}`);
    await store.markDigested(ids, new Date("2026-10-02T00:00:00.000Z"));

    const purged = await store.purgeBefore(new Date("2026-11-01T00:00:00.000Z"));
    expect(purged).toBe(120);
    const left = await store.listUndigested(10);
    expect(left.map((r) => r.id)).toEqual(["keep-undigested"]);
  });

  it("看板列表支持通配符转义搜索与游标翻页", async () => {
    const db = createSqliteD1();
    const store = new D1MessageStore(db);
    const repo = new D1DashboardRepository(db);

    await store.save(
      makeRecord("a", { subject: "100% off_sale", receivedAt: "2026-11-30T01:00:00.000Z" }),
    );
    await store.save(
      makeRecord("b", { subject: "1000 offXsale", receivedAt: "2026-11-30T02:00:00.000Z" }),
    );

    const matched = await repo.list(
      { range: "7d", q: "100% off_sale", limit: 10 },
      new Date("2026-11-29T00:00:00.000Z"),
    );
    expect(matched.items.map((r) => r.id)).toEqual(["a"]);

    const page1 = await repo.list({ range: "7d", limit: 1 }, new Date("2026-11-29T00:00:00.000Z"));
    expect(page1.items.map((r) => r.id)).toEqual(["b"]);
    expect(page1.nextCursor).toBeTruthy();
  });

  it("D1PolicyStore 条件插入实现原子乐观并发控制", async () => {
    const db = createSqliteD1();
    const store = new D1PolicyStore(db);

    const v1 = await store.append(
      "settings",
      { a: 1 },
      {
        createdBy: "u@example.com",
        createdAt: "2026-11-30T00:00:00Z",
        note: "init",
        baseVersion: 0,
      },
    );
    expect(v1).toBe(1);

    const conflict = await store.append(
      "settings",
      { a: 2 },
      {
        createdBy: "u@example.com",
        createdAt: "2026-11-30T00:01:00Z",
        note: "stale",
        baseVersion: 0,
      },
    );
    expect(conflict).toBe("conflict");

    const v2 = await store.append(
      "settings",
      { a: 3 },
      { createdBy: "u@example.com", createdAt: "2026-11-30T00:02:00Z", note: "ok", baseVersion: 1 },
    );
    expect(v2).toBe(2);
    expect((await store.latest("settings"))?.data).toEqual({ a: 3 });
  });
});
