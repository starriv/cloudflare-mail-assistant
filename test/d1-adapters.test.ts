import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { D1DashboardRepository } from "../src/adapters/d1-dashboard";
import { D1PolicyStore } from "../src/adapters/d1-policy-store";
import { D1MessageStore } from "../src/adapters/d1-store";
import { D1MailboxRepository } from "../src/api/mailbox-repo";
import { parseV1MessageQuery } from "../src/api/schemas";
import type { MessageRecord } from "../src/domain/types";

function createSqliteD1(): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync("migrations/0001_init.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0002_remove_digest_and_add_ai_glance.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0003_maintenance.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0004_message_follow_up.sql", "utf8"));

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
    action: "inbox",
    decisionSource: "ai",
    decisionReason: "归入普通收件",
    auth: { spf: "pass", dkim: "pass", dmarc: "pass", authservId: "mx.cloudflare.net" },
    classifierTrace: null,
    senderRuleId: null,
    rawKey: `2026/11/30/${id}.eml`,
    ...over,
  };
}

describe("D1 adapters (real SQLite)", () => {
  it("归档和拦截永久取消提醒，恢复收件后可另设提醒，并独立保留跟进状态", async () => {
    const db = createSqliteD1();
    const store = new D1MessageStore(db);
    const mailbox = new D1MailboxRepository(db);
    const now = new Date("2026-12-01T08:00:00.000Z");
    const snoozedUntil = "2026-12-02T08:00:00.000Z";
    const task = { category: "action_required", snoozedUntil } as const;
    await store.save(makeRecord("blocked", { ...task, action: "quarantine" }));
    await store.save(makeRecord("archived", { ...task, archivedAt: now.toISOString() }));
    await store.save(makeRecord("m", task));
    for (const id of ["blocked", "archived"]) {
      expect(await mailbox.get(id)).toMatchObject({ followUp: "none", snoozedUntil: null });
    }
    expect(await mailbox.patch("m", { action: "quarantine" }, now)).toMatchObject({
      followUp: "pending",
      snoozedUntil: null,
    });
    await expect(mailbox.patch("m", { snoozedUntil, isRead: true }, now)).rejects.toMatchObject({
      status: 422,
    });
    expect(await mailbox.patch("m", { action: "forward" }, now)).toMatchObject({
      isRead: false,
      snoozedUntil: null,
    });
    await mailbox.patch("m", { snoozedUntil, followUp: "done" }, now);
    await mailbox.batch(["m"], "archive", now);
    expect(await mailbox.get("m")).toMatchObject({ followUp: "done", snoozedUntil: null });
    await expect(mailbox.patch("m", { snoozedUntil, followUp: "none" }, now)).rejects.toMatchObject(
      { status: 422 },
    );
    expect(await mailbox.patch("m", { archived: false, snoozedUntil }, now)).toMatchObject({
      followUp: "done",
      snoozedUntil,
    });
    await mailbox.patch("m", { archived: true }, now);
    await mailbox.batch(["m"], "unarchive", now);
    expect(await mailbox.get("m")).toMatchObject({ followUp: "done", snoozedUntil: null });
    expect(parseV1MessageQuery(new URLSearchParams("followUp=bogus"))).not.toHaveProperty(
      "followUp",
    );
  });

  it("统计概览按重点、普通收件、拦截分项计数，并汇总 AI 速览窗口未读数", async () => {
    const db = createSqliteD1();
    const store = new D1MessageStore(db);
    const repo = new D1DashboardRepository(db);

    await store.save(makeRecord("f1", { action: "forward" }));
    await store.save(makeRecord("q1", { action: "quarantine" }));
    await store.save(makeRecord("i1", { action: "inbox" }));
    await store.save(makeRecord("i2", { action: "inbox", isRead: true }));

    const stats = await repo.stats(new Date("2026-11-29T00:00:00.000Z"), 480);
    expect(stats.total).toBe(4);
    expect(stats.unread).toBe(3);
    expect(stats.byAction).toEqual({ forward: 1, inbox: 2, quarantine: 1 });
    expect(stats.glanceSummary.openTodos).toBe(0);
    expect(stats.glanceSummary.status).toBe("idle");
  });

  it("总览阅读状态与同一时段的全部收件筛选一致，重点可跨已读和未读", async () => {
    const db = createSqliteD1();
    const store = new D1MessageStore(db);
    const repo = new D1DashboardRepository(db);
    const mailbox = new D1MailboxRepository(db);
    const now = new Date("2026-12-01T08:00:00.000Z");
    const since = new Date("2026-11-30T08:00:00.000Z");
    const list = async (filters: string) => {
      const params = new URLSearchParams(`view=all&direction=inbound&range=1d&${filters}`);
      const page = await mailbox.list(parseV1MessageQuery(params), now);
      return page.items.map((m) => m.id).sort();
    };
    expect(await repo.stats(since, 0)).toMatchObject({ total: 0, unread: 0 });
    await store.save(makeRecord("archived", { action: "forward", archivedAt: now.toISOString() }));
    await store.save(
      makeRecord("snoozed", { snoozedUntil: "2026-12-02T00:00:00.000Z", isRead: true }),
    );
    await store.save(makeRecord("priority", { action: "forward", isRead: true }));
    await store.save(makeRecord("blocked", { action: "quarantine" }));
    await store.save(makeRecord("old", { receivedAt: "2026-11-30T07:59:59.999Z" }));
    await store.save(makeRecord("deleted", { deletedAt: now.toISOString() }));
    await store.save(makeRecord("sent", { direction: "outbound", action: "sent", isRead: true }));

    const stats = await repo.stats(since, 0);
    expect(stats).toMatchObject({ total: 4, unread: 2, byAction: { forward: 2 } });
    expect(await list("unreadOnly=1")).toEqual(["archived", "blocked"]);
    expect(await list("readOnly=1")).toEqual(["priority", "snoozed"]);
    expect(await list("readOnly=true&outcome=forward")).toEqual(["priority"]);
    expect(await list("unreadOnly=0&readOnly=false")).toHaveLength(stats.total);
    expect(await list("readOnly=1&unreadOnly=1")).toEqual(["archived", "blocked"]);

    await mailbox.patch("archived", { isRead: true }, now);
    expect(await repo.stats(since, 0)).toMatchObject({ total: 4, unread: 1 });
    expect(await list("readOnly=1")).toEqual(["archived", "priority", "snoozed"]);
  });

  it("purgeBefore 清理过期未标星收件并保留未到期记录", async () => {
    const db = createSqliteD1();
    const store = new D1MessageStore(db);

    for (let i = 0; i < 120; i++) {
      await store.save(
        makeRecord(`m-${i}`, {
          receivedAt: `2026-10-01T00:00:${String(i % 60).padStart(2, "0")}.000Z`,
        }),
      );
    }
    await store.save(makeRecord("keep-recent", { receivedAt: "2026-11-20T00:00:00.000Z" }));

    const { purged, rawKeys } = await store.purgeBefore(new Date("2026-11-01T00:00:00.000Z"));
    expect(purged).toBe(120);
    expect(rawKeys).toHaveLength(120);
    const left = await db
      .prepare("SELECT id FROM messages WHERE deleted_at IS NULL")
      .all<{ id: string }>();
    expect(left.results.map((r) => r.id)).toEqual(["keep-recent"]);
  });

  it("总览下钻按滚动时段和处理方式包含归档、稍后处理的收件", async () => {
    const db = createSqliteD1();
    const store = new D1MessageStore(db);
    const mailbox = new D1MailboxRepository(db);
    const now = new Date("2026-12-26T13:00:00Z");
    const since = new Date(now.getTime() - 86400000);
    for (const id of ["old", "boundary", "archived", "snoozed", "other"]) {
      await store.save(
        makeRecord(id, {
          receivedAt: new Date(since.getTime() + (id === "old" ? -1 : 0)).toISOString(),
          action: id === "other" ? "inbox" : "forward",
        }),
      );
    }
    await mailbox.patch("archived", { archived: true }, now);
    await mailbox.patch("snoozed", { snoozedUntil: "2027-01-01T00:00:00Z" }, now);
    const q = parseV1MessageQuery(
      new URLSearchParams("view=all&direction=inbound&range=1d&outcome=forward"),
    );
    const list = await mailbox.list(q, now);
    expect(list.items.map((m) => m.id).sort()).toEqual(["archived", "boundary", "snoozed"]);
    expect(parseV1MessageQuery(new URLSearchParams("range=bogus&outcome=bogus"))).toEqual({
      view: "focus",
      limit: 50,
    });
  });

  it("附件、未分类和关键字在翻页前共同筛选", async () => {
    const db = createSqliteD1();
    const store = new D1MessageStore(db);
    const mailbox = new D1MailboxRepository(db);
    for (const id of ["first", "second", "plain", "other", "classified"]) {
      await store.save(
        makeRecord(id, {
          category: id === "classified" ? "personal" : null,
          subject: id === "other" ? "other" : "budget",
          hasAttachments: id !== "plain",
        }),
      );
    }
    const filters = parseV1MessageQuery(
      new URLSearchParams("view=all&category=unclassified&q=budget&hasAttachments=1&limit=1"),
    );
    const page = await mailbox.list(filters, new Date());
    const next = await mailbox.list(
      parseV1MessageQuery(
        new URLSearchParams({
          view: "all",
          category: "unclassified",
          q: "budget",
          hasAttachments: "true",
          cursor: page.nextCursor ?? "",
        }),
      ),
      new Date(),
    );
    expect([...page.items, ...next.items].map((m) => m.id).sort()).toEqual(["first", "second"]);
    expect(next.nextCursor).toBeNull();
  });

  it("分页同步不会跳过同一 seq 分组的剩余行", async () => {
    const db = createSqliteD1();
    const store = new D1MessageStore(db);
    const mailbox = new D1MailboxRepository(db);
    const ids = Array.from({ length: 5 }, (_, i) => `g-${i}`);
    for (const id of ids) await store.save(makeRecord(id));
    const base = (await mailbox.sync(0)).latestSeq;
    // 一次 batch 更新让 5 行共享同一个 seq
    await mailbox.batch(ids, "mark_read", new Date("2026-12-01T00:00:00.000Z"));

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

  it("历史试跑在分页前排除未保存原文的邮件", async () => {
    const db = createSqliteD1();
    const store = new D1MessageStore(db);
    const repo = new D1DashboardRepository(db);
    await store.save(makeRecord("a"));
    await store.save(makeRecord("b", { rawKey: null }));
    const page = await repo.list(
      { range: "7d", rawOnly: true, limit: 1 },
      new Date("2026-11-29T00:00:00.000Z"),
    );
    expect(page.items.map((r) => r.id)).toEqual(["a"]);
    expect(page.nextCursor).toBeFalsy();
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

  it("删除普通收件记录后返回 R2 key 且不再出现在统计中", async () => {
    const db = createSqliteD1();
    const store = new D1MessageStore(db);
    const repo = new D1DashboardRepository(db);

    await store.save(makeRecord("d1", { action: "inbox" }));
    await store.save(makeRecord("d2", { action: "inbox" }));
    await store.save(makeRecord("q1", { action: "quarantine", rawKey: null }));

    const res = await repo.delete(["d1", "q1", "missing"]);
    expect(res).toEqual({ deleted: 2, rawKeys: ["2026/11/30/d1.eml"] });

    const stats = await repo.stats(new Date("2026-11-29T00:00:00.000Z"), 480);
    expect(stats.total).toBe(1);
    expect(stats.byAction.inbox).toBe(1);
  });
});

describe("0004 跟进状态迁移", () => {
  it("只为仍在收件箱的行动类邮件开启跟进，清理冲突提醒并分配增量同步序号", () => {
    const sqlite = new DatabaseSync(":memory:");
    sqlite.exec(readFileSync("migrations/0001_init.sql", "utf8"));
    sqlite.exec(readFileSync("migrations/0002_remove_digest_and_add_ai_glance.sql", "utf8"));
    sqlite.exec(readFileSync("migrations/0003_maintenance.sql", "utf8"));
    sqlite.exec(`
      UPDATE sync_state SET seq = 20 WHERE k = 'messages';
      INSERT INTO messages (id, received_at, from_address, to_address, subject, action, decision_source, decision_reason, category, direction, archived_at, deleted_at, snoozed_until, sync_seq)
      VALUES ('active','t','a','b','1','forward','ai','','action_required','inbound',NULL,NULL,NULL,1),
             ('later','t','a','b','2','inbox','ai','','action_required','inbound',NULL,NULL,'2027-01-01T00:00:00Z',2),
             ('archived','t','a','b','3','forward','ai','','action_required','inbound','t',NULL,'2027-01-01T00:00:00Z',3),
             ('blocked','t','a','b','4','quarantine','ai','','action_required','inbound',NULL,NULL,'2027-01-01T00:00:00Z',4),
             ('sent','t','a','b','5','sent','user','','action_required','outbound',NULL,NULL,'2027-01-01T00:00:00Z',5),
             ('deleted','t','a','b','6','forward','ai','','action_required','inbound',NULL,'t',NULL,6),
             ('normal','t','a','b','7','inbox','ai','','personal','inbound',NULL,NULL,NULL,7);
    `);
    sqlite.exec(readFileSync("migrations/0004_message_follow_up.sql", "utf8"));
    expect(
      sqlite
        .prepare("SELECT id, follow_up, snoozed_until, sync_seq FROM messages ORDER BY sync_seq")
        .all(),
    ).toEqual([
      { id: "deleted", follow_up: "none", snoozed_until: null, sync_seq: 6 },
      { id: "normal", follow_up: "none", snoozed_until: null, sync_seq: 7 },
      { id: "active", follow_up: "pending", snoozed_until: null, sync_seq: 21 },
      {
        id: "later",
        follow_up: "pending",
        snoozed_until: "2027-01-01T00:00:00.000Z",
        sync_seq: 22,
      },
      { id: "archived", follow_up: "none", snoozed_until: null, sync_seq: 23 },
      { id: "blocked", follow_up: "none", snoozed_until: null, sync_seq: 24 },
      { id: "sent", follow_up: "none", snoozed_until: null, sync_seq: 25 },
    ]);
    expect(sqlite.prepare("SELECT seq FROM sync_state WHERE k = 'messages'").get()?.seq).toBe(25);
    // 旧版 Worker 在发布窗口和回滚时不会传 follow_up，但仍须得到相同的初始值。
    sqlite.exec(`
      INSERT INTO messages (id, received_at, from_address, to_address, subject, action, decision_source, decision_reason, category)
      VALUES ('legacy-active','t','a','b','8','forward','ai','','action_required'),
             ('legacy-quarantine','t','a','b','9','quarantine','ai','','action_required'),
             ('legacy-normal','t','a','b','10','inbox','ai','','personal');
      INSERT INTO messages (id, received_at, from_address, to_address, subject, action, decision_source, decision_reason, category, follow_up)
      VALUES ('explicit-none','t','a','b','11','inbox','ai','','action_required','none');
    `);
    expect(
      sqlite.prepare("SELECT id, follow_up FROM messages WHERE sync_seq = 0 ORDER BY id").all(),
    ).toEqual([
      { id: "explicit-none", follow_up: "none" },
      { id: "legacy-active", follow_up: "pending" },
      { id: "legacy-normal", follow_up: "none" },
      { id: "legacy-quarantine", follow_up: "none" },
    ]);
    expect(() => sqlite.exec("UPDATE messages SET follow_up = NULL WHERE id = 'active'")).toThrow();
    expect(() =>
      sqlite.exec("UPDATE messages SET follow_up = 'pending' WHERE id = 'sent'"),
    ).toThrow();
    expect(() =>
      sqlite.exec("UPDATE messages SET follow_up = 'invalid' WHERE id = 'active'"),
    ).toThrow();
    sqlite.close();
  });
});

describe("0003 迁移与同步", () => {
  it("按 JSON 路径更新类别和发件人规则，已有客户端可增量同步，重复执行不改序号", () => {
    const sqlite = new DatabaseSync(":memory:");
    sqlite.exec(readFileSync("migrations/0001_init.sql", "utf8"));
    sqlite.exec(`
      INSERT INTO sync_state VALUES ('messages', 20);
      INSERT INTO messages (id, received_at, from_address, to_address, subject, action, decision_source, decision_reason, sync_seq)
      VALUES ('m1','t','a','b','1','digest','ai','这类邮件设为放进早报',1),
             ('m2','t','a','b','2','digest','rule','发件人规则：hello',2),
             ('m3','t','a','b','3','forward','rule','重要',3);
    `);
    const rules = {
      categories: { action_required: { action: "digest", review: true } },
      senderRules: [
        { action: "digest", note: '保留 "action":"digest"' },
        { action: "quarantine", note: "保留这条" },
      ],
    };
    sqlite
      .prepare("INSERT INTO policies VALUES ('rules', ?, 'u','t')")
      .run(JSON.stringify(rules).replaceAll('"action":', '"action" :\n  '));
    sqlite.exec(readFileSync("migrations/0002_remove_digest_and_add_ai_glance.sql", "utf8"));
    const migration = readFileSync("migrations/0003_maintenance.sql", "utf8");
    for (let i = 0; i < 2; i++) {
      sqlite.exec(migration);
      const policy = sqlite.prepare("SELECT data FROM policies WHERE kind = 'rules'").get();
      expect(JSON.parse(String(policy?.data))).toEqual({
        categories: { action_required: { action: "inbox", review: true } },
        senderRules: [
          { action: "inbox", note: '保留 "action":"digest"' },
          { action: "quarantine", note: "保留这条" },
        ],
      });
      expect(sqlite.prepare("SELECT seq FROM sync_state WHERE k='messages'").get()?.seq).toBe(22);
      expect(
        sqlite
          .prepare(
            "SELECT id, sync_seq, decision_reason FROM messages WHERE sync_seq > 20 ORDER BY sync_seq",
          )
          .all(),
      ).toEqual([
        { id: "m1", sync_seq: 21, decision_reason: "归入普通收件" },
        { id: "m2", sync_seq: 22, decision_reason: "发件人规则：hello" },
      ]);
      expect(sqlite.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    }
    sqlite.close();
  });

  it("概览与收信共用设置校验和默认值", async () => {
    const db = createSqliteD1();
    const repo = new D1DashboardRepository(db);
    const policies = new D1PolicyStore(db);
    const save = (data: unknown, at: string, previous: string | null) =>
      policies.put("settings", data, { updatedAt: at, updatedBy: "test" }, previous);
    await save({ glanceEnabled: false, glanceWindowHours: 48 }, "t1", null);
    const stats = async () => (await repo.stats(new Date(0), 0)).glanceSummary;
    expect(await stats()).toMatchObject({ enabled: false, windowHours: 48, windowMaxMessages: 50 });
    await save({ glanceEnabled: false, glanceWindowHours: 169 }, "t2", "t1");
    expect(await stats()).toMatchObject({ enabled: false, windowHours: 24 });
  });
});
