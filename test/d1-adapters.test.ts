import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { D1DashboardRepository } from "../src/adapters/d1-dashboard";
import { D1PolicyStore } from "../src/adapters/d1-policy-store";
import { D1MessageStore } from "../src/adapters/d1-store";
import { D1MailboxRepository } from "../src/api/mailbox-repo";
import type { MessageRecord } from "../src/domain/types";

function createSqliteD1(): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync("migrations/0001_init.sql", "utf8"));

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

  return {
    prepare: (sql: string) => makeStmt(sql),
    async batch<T = unknown>(stmts: D1PreparedStatement[]) {
      const out: D1Result<T>[] = [];
      for (const s of stmts) {
        const rawSql = (s as unknown as { __sql?: string }).__sql?.trim().toUpperCase() ?? "";
        out.push(rawSql.startsWith("SELECT") ? await s.all<T>() : await s.run<T>());
      }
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
    decisionReason: "这类邮件设为放进早报",
    auth: { spf: "pass", dkim: "pass", dmarc: "pass", authservId: "mx.cloudflare.net" },
    classifierTrace: null,
    senderRuleId: null,
    rawKey: `2026/11/30/${id}.eml`,
    digestedAt: null,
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

    const { purged, rawKeys } = await store.purgeBefore(new Date("2026-11-01T00:00:00.000Z"));
    expect(purged).toBe(120);
    // 过期收件的 .eml 由清理任务显式删除，不再依赖整桶生命周期规则
    expect(rawKeys).toHaveLength(120);
    const left = await store.listUndigested(10);
    expect(left.map((r) => r.id)).toEqual(["keep-undigested"]);
  });

  it("分页同步不会跳过同一 seq 分组的剩余行", async () => {
    const db = createSqliteD1();
    const store = new D1MessageStore(db);
    const mailbox = new D1MailboxRepository(db);
    const ids = Array.from({ length: 5 }, (_, i) => `g-${i}`);
    for (const id of ids) await store.save(makeRecord(id));
    const base = (await mailbox.sync(0)).latestSeq;
    // 一次 markDigested 让 5 行共享同一个 seq
    await store.markDigested(ids, new Date("2026-12-01T00:00:00.000Z"));

    const page1 = await mailbox.sync(base, undefined, 2);
    expect(page1.updated).toHaveLength(2);
    expect(page1.nextCursor).not.toBeNull();
    // 只用 afterSeq 续传（不带游标）也必须拿到剩余 3 行
    const rest = await mailbox.sync(page1.latestSeq, undefined, 10);
    const seen = new Set([...page1.updated, ...rest.updated].map((m) => m.id));
    expect([...seen].sort()).toEqual(ids);
  });

  it("保留期清理留下墓碑并清空内容；墓碑被物理删除后旧检查点要求全量重同步", async () => {
    const db = createSqliteD1();
    const store = new D1MessageStore(db);
    const mailbox = new D1MailboxRepository(db);
    await store.save(
      makeRecord("old", {
        receivedAt: "2026-01-01T00:00:00.000Z",
        keyInfo: { otp: "123456" } as MessageRecord["keyInfo"],
      }),
    );
    await store.markDigested(["old"], new Date("2026-01-02T00:00:00.000Z"));
    const checkpoint = (await mailbox.sync(0)).latestSeq;

    await store.purgeBefore(new Date("2026-06-01T00:00:00.000Z"));
    const afterPurge = await mailbox.sync(checkpoint);
    expect(afterPurge.deletedIds).toEqual(["old"]);
    expect(afterPurge.resyncRequired).toBe(false);
    const row = (await db
      .prepare("SELECT subject, key_info, summary, raw_key FROM messages WHERE id = 'old'")
      .first()) as Record<string, unknown>;
    expect(row).toEqual({ subject: "", key_info: "{}", summary: null, raw_key: null });

    // 墓碑超过保留期后被物理删除：停留在旧检查点的客户端已无法得知这次删除
    await store.purgeBefore(new Date("2100-01-01T00:00:00.000Z"));
    expect((await mailbox.sync(checkpoint)).resyncRequired).toBe(true);
    expect((await mailbox.sync(0)).resyncRequired).toBe(false);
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

  it("D1PolicyStore 按 kind 单行覆盖保存并独立读写", async () => {
    const db = createSqliteD1();
    const store = new D1PolicyStore(db);

    expect(await store.get("settings")).toBeNull();

    expect(
      await store.put(
        "settings",
        { a: 1 },
        { updatedBy: "u@example.com", updatedAt: "2026-11-30T00:00:00Z" },
        null,
      ),
    ).toBe(true);
    expect(await store.get("settings")).toEqual({
      data: { a: 1 },
      updatedBy: "u@example.com",
      updatedAt: "2026-11-30T00:00:00Z",
    });

    // 基于过期快照（或以为尚无记录）的写入被拒绝
    expect(
      await store.put(
        "settings",
        { a: 9 },
        { updatedBy: "x", updatedAt: "2026-11-30T00:01:00Z" },
        null,
      ),
    ).toBe(false);
    expect(
      await store.put(
        "settings",
        { a: 9 },
        { updatedBy: "x", updatedAt: "2026-11-30T00:01:00Z" },
        "2026-01-01T00:00:00Z",
      ),
    ).toBe(false);

    expect(
      await store.put(
        "settings",
        { a: 2 },
        { updatedBy: "u2@example.com", updatedAt: "2026-11-30T00:05:00Z" },
        "2026-11-30T00:00:00Z",
      ),
    ).toBe(true);
    expect(await store.get("settings")).toEqual({
      data: { a: 2 },
      updatedBy: "u2@example.com",
      updatedAt: "2026-11-30T00:05:00Z",
    });
    expect(await store.get("rules")).toBeNull();
  });

  it("删除待进早报的收信记录后返回 R2 key 且不再出现在早报队列与统计中", async () => {
    const db = createSqliteD1();
    const store = new D1MessageStore(db);
    const repo = new D1DashboardRepository(db);

    await store.save(makeRecord("d1", { action: "digest" }));
    await store.save(makeRecord("d2", { action: "digest" }));
    await store.save(makeRecord("q1", { action: "quarantine", rawKey: null }));

    const res = await repo.delete(["d1", "q1", "missing"]);
    expect(res).toEqual({ deleted: 2, rawKeys: ["2026/11/30/d1.eml"] });

    // 每日早报只拉到未被删除的 d2
    const undigested = await store.listUndigested(50);
    expect(undigested.map((r) => r.id)).toEqual(["d2"]);

    const stats = await repo.stats(new Date("2026-11-29T00:00:00.000Z"), 480);
    expect(stats.total).toBe(1);
    expect(stats.queue.pending).toBe(1);
  });
});
