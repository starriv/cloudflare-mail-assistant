import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { D1DashboardRepository } from "../src/adapters/d1-dashboard";
import { D1PolicyStore } from "../src/adapters/d1-policy-store";
import { D1MessageStore } from "../src/adapters/d1-store";
import type {
  AiMailAssistant,
  RemoteImagesAiResult,
  RemoteImagesDecisionInput,
} from "../src/api/ai-assistant";
import { D1AttachmentsRepository } from "../src/api/attachments-repo";
import { D1TokenStore } from "../src/api/auth";
import type { RemoteImagesDecision } from "../src/api/contract";
import { D1DevicesRepository } from "../src/api/devices-repo";
import { D1DraftsRepository } from "../src/api/drafts-repo";
import { D1IdempotencyRepository } from "../src/api/idempotency-repo";
import { D1MailboxRepository } from "../src/api/mailbox-repo";
import {
  buildCanonicalString,
  D1NonceStore,
  encodeBase64Url,
  type NonceStore,
  SIG_HEADER_NONCE,
  SIG_HEADER_SIGNATURE,
  SIG_HEADER_TIMESTAMP,
  sha256Base64Url,
} from "../src/api/request-signing";
import { handleV1Api, type V1ApiDeps } from "../src/api/router";
import { type DashboardDeps, handleDashboard } from "../src/dashboard/router";
import { API_SCOPES, type ApiScope, type MessageRecord } from "../src/domain/types";
import { D1GlanceRepository } from "../src/glance/repository";
import { GlanceService } from "../src/glance/service";
import { silentLogger } from "../src/lib/logger";
import { handleEmail } from "../src/pipeline/handle-email";
import {
  classification,
  eml,
  FakeClassifier,
  FakeInbound,
  FakeMailer,
  testConfig,
  testRules,
} from "./helpers";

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

class MemoryR2 {
  objects = new Map<string, Uint8Array>();

  async get(key: string): Promise<ReadableStream | null> {
    const data = this.objects.get(key);
    if (!data) return null;
    return new ReadableStream({
      start(c) {
        c.enqueue(data);
        c.close();
      },
    });
  }

  async put(key: string, data: Uint8Array): Promise<void> {
    this.objects.set(key, data);
  }

  async delete(keys: string[]): Promise<void> {
    for (const k of keys) this.objects.delete(k);
  }
}

class FakeAiAssistant implements AiMailAssistant {
  lastInput: { originalBody: string; instruction: string } | null = null;
  remoteImageCalls: RemoteImagesDecisionInput[] = [];
  nextRemoteImageDecision: () => Promise<RemoteImagesAiResult> = async () => ({
    allow: true,
    confidence: 0.92,
  });

  async generateReplyDraft(input: {
    original: MessageRecord;
    originalBody: string;
    instruction: string;
  }) {
    this.lastInput = { originalBody: input.originalBody, instruction: input.instruction };
    return {
      subject: `Re: ${input.original.subject}`,
      textBody: `AI 草稿：${input.instruction}`,
    };
  }

  async polishDraft(input: { subject: string; textBody: string; instruction: string }) {
    return {
      subject: `${input.subject}（已润色）`,
      textBody: `${input.textBody}\n[润色：${input.instruction}]`,
    };
  }

  async decideRemoteImages(input: RemoteImagesDecisionInput): Promise<RemoteImagesAiResult> {
    this.remoteImageCalls.push(input);
    return this.nextRemoteImageDecision();
  }
}

async function generateDeviceKeyPair() {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const rawPub = new Uint8Array(
    (await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer,
  );
  return {
    privateKey: pair.privateKey,
    publicKeyB64Url: encodeBase64Url(rawPub),
  };
}

async function signRequestHeaders(args: {
  method: string;
  target: string;
  body?: string | Uint8Array;
  token: string;
  privateKey: CryptoKey;
  timestamp: string;
  nonce: string;
}): Promise<Record<string, string>> {
  const bodyBytes =
    args.body instanceof Uint8Array ? args.body : new TextEncoder().encode(args.body ?? "");
  const [bodySha256, tokenSha256] = await Promise.all([
    sha256Base64Url(bodyBytes),
    sha256Base64Url(args.token),
  ]);
  const canonical = buildCanonicalString({
    method: args.method,
    target: args.target,
    timestamp: args.timestamp,
    nonce: args.nonce,
    bodySha256,
    tokenSha256,
  });
  const sigBuf = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    args.privateKey,
    new TextEncoder().encode(canonical),
  );
  return {
    [SIG_HEADER_TIMESTAMP]: args.timestamp,
    [SIG_HEADER_NONCE]: args.nonce,
    [SIG_HEADER_SIGNATURE]: encodeBase64Url(new Uint8Array(sigBuf)),
  };
}

function makeHarness(overrides: { nonces?: NonceStore } = {}) {
  const db = createSqliteD1();
  const r2 = new MemoryR2();
  const mailer = new FakeMailer();
  const store = new D1MessageStore(db);
  const policyStore = new D1PolicyStore(db);
  const dashboardRepo = new D1DashboardRepository(db);
  const config = testConfig();
  let seq = 0;
  let nonceSeq = 0;
  let currentNow = new Date("2026-12-01T10:00:00.000Z");

  const tokens = new D1TokenStore(
    db,
    () => `11111111-1111-4111-8111-${String(++seq).padStart(12, "0")}`,
  );
  const policy = {
    store: policyStore,
    env: config,
    readonly: {
      destination: config.destination,
      senderAddress: config.sender.address,
      timezone: config.timezone,
      trustedAuthservSuffix: config.trustedAuthservSuffix,
      accessTeamDomain: "",
    },
    repo: dashboardRepo,
    tester: null,
    logger: silentLogger,
    now: () => currentNow,
  };

  const deps: V1ApiDeps = {
    tokens,
    nonces: overrides.nonces ?? new D1NonceStore(db),
    mailbox: new D1MailboxRepository(db),
    store,
    drafts: new D1DraftsRepository(
      db,
      () => `22222222-2222-4222-8222-${String(++seq).padStart(12, "0")}`,
    ),
    attachments: new D1AttachmentsRepository(db),
    idempotency: new D1IdempotencyRepository(db),
    devices: new D1DevicesRepository(
      db,
      () => `33333333-3333-4333-8333-${String(++seq).padStart(12, "0")}`,
    ),
    raw: r2,
    archive: {
      async put(key, raw) {
        r2.objects.set(key, raw);
      },
    },
    mailer,
    ai: new FakeAiAssistant(),
    policy,
    sender: config.sender,
    destination: config.destination,
    timezone: config.timezone,
    retentionDays: config.retentionDays,
    maxAttachBytes: config.maxAttachBytes,
    logger: silentLogger,
    now: () => currentNow,
    newId: () => `44444444-4444-4444-8444-${String(++seq).padStart(12, "0")}`,
  };

  const dashboardDeps: DashboardDeps = {
    access: {
      async verify(req) {
        return req.headers.get("x-test-access") === "ok"
          ? { email: "owner@mydomain.com", sub: "sub-owner" }
          : null;
      },
    },
    repo: dashboardRepo,
    raw: r2,
    assets: {
      async fetch() {
        return new Response("ok");
      },
    },
    policy,
    tokens: { tokens, logger: silentLogger, now: () => currentNow },
    mailbox: async () => deps,
    timezone: config.timezone,
    logger: silentLogger,
    now: () => currentNow,
  };

  const rawReq = (path: string, init: RequestInit & { token?: string } = {}) => {
    const headers = new Headers(init.headers);
    if (init.token) headers.set("Authorization", `Bearer ${init.token}`);
    return handleV1Api(new Request(`https://mail.example.com${path}`, { ...init, headers }), deps);
  };

  const dashReq = (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.set("x-test-access", "ok");
    headers.set("origin", "https://mail.example.com");
    return handleDashboard(
      new Request(`https://mail.example.com${path}`, { ...init, headers }),
      dashboardDeps,
    );
  };

  const createSignedClient = async (scopes: ApiScope[] = [...API_SCOPES]) => {
    const device = await generateDeviceKeyPair();
    const res = await dashReq("/dashboard/api/tokens", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "App Device",
        scopes,
        devicePublicKey: device.publicKeyB64Url,
      }),
    });
    const created = (await res?.json()) as { id: string; token: string };

    const call = async (
      path: string,
      init: Omit<RequestInit, "body"> & { body?: string | Uint8Array } = {},
    ) => {
      const method = (init.method ?? "GET").toUpperCase();
      const ts = String(Math.floor(currentNow.getTime() / 1000));
      const nonce = `nonce_${String(++nonceSeq).padStart(12, "0")}`;
      const sigHeaders = await signRequestHeaders({
        method,
        target: path,
        ...(init.body !== undefined ? { body: init.body } : {}),
        token: created.token,
        privateKey: device.privateKey,
        timestamp: ts,
        nonce,
      });
      const headers = new Headers(init.headers);
      for (const [k, v] of Object.entries(sigHeaders)) headers.set(k, v);
      return rawReq(path, { ...init, method, headers, token: created.token });
    };

    return { id: created.id, token: created.token, device, call };
  };

  const setNow = (iso: string) => {
    currentNow = new Date(iso);
  };

  return {
    deps,
    db,
    r2,
    mailer,
    store,
    policyStore,
    dashboardRepo,
    rawReq,
    dashReq,
    createSignedClient,
    setNow,
    now: () => currentNow,
  };
}

function makeMsg(id: string, over: Partial<MessageRecord> = {}): MessageRecord {
  return {
    id,
    receivedAt: "2026-12-01T08:00:00.000Z",
    messageId: `<${id}@example.com>`,
    fromAddress: "alice@example.com",
    fromName: "Alice",
    toAddress: "me@mydomain.com",
    subject: `Subject ${id}`,
    category: "personal",
    importance: "high",
    confidence: 0.95,
    summary: "Alice 发来会议确认。",
    keyInfo: {},
    action: "forward",
    decisionSource: "ai",
    decisionReason: "重要个人邮件",
    auth: { spf: "pass", dkim: "pass", dmarc: "pass", authservId: "mx.cloudflare.net" },
    classifierTrace: null,
    senderRuleId: null,
    rawKey: `2026/12/01/${id}.eml`,
    direction: "inbound",
    threadId: `${id}@example.com`,
    inReplyTo: null,
    references: [],
    cc: [],
    bcc: [],
    replyTo: null,
    snippet: "Hi, can we meet tomorrow?",
    hasAttachments: false,
    isRead: false,
    isStarred: false,
    archivedAt: null,
    snoozedUntil: null,
    updatedAt: "2026-12-01T08:00:00.000Z",
    deletedAt: null,
    ...over,
  };
}

describe("External App API (/api/v1) & Architecture Hardening", () => {
  it("管理面 /dashboard/api/tokens 签发令牌，数据面 /api/v1 严格强制 Bearer + MAIL-SIG-V1 签名与退登自吊销", async () => {
    const { rawReq, dashReq, createSignedClient } = makeHarness();

    // /api/v1 不接受无 Bearer 请求（即使带 Access 头也拒绝，彻底隔离 Cookie/CSRF）
    const noBearer = await rawReq("/api/v1/me", {
      headers: { "x-test-access": "ok" },
    });
    expect(noBearer?.status).toBe(401);
    expect(noBearer?.headers.get("X-Request-Id")).toBeTruthy();

    // 管理面拒绝非法 P-256 公钥
    const badKeyRes = await dashReq("/dashboard/api/tokens", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Bad Key",
        scopes: ["mail:read"],
        devicePublicKey: "invalid-key",
      }),
    });
    expect(badKeyRes?.status).toBe(422);

    const reader = await createSignedClient(["mail:read"]);

    // 携带 Bearer 但不签名 -> 401 SIGNATURE_MISSING
    const unsigned = await rawReq("/api/v1/me", { token: reader.token });
    expect(unsigned?.status).toBe(401);
    const unsignedBody = (await unsigned?.json()) as { error?: { details?: { reason?: string } } };
    expect(unsignedBody.error?.details?.reason).toBe("SIGNATURE_MISSING");

    // 签名请求正常访问
    const meRes = await reader.call("/api/v1/me");
    expect(meRes?.status).toBe(200);

    // 缺少 mail:send scope 被 403 拒绝
    const forbidden = await reader.call("/api/v1/messages/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        to: [{ address: "bob@example.com" }],
        subject: "Hi",
        textBody: "Test",
      }),
    });
    expect(forbidden?.status).toBe(403);

    // 客户端主动退登 /auth/logout 无需 admin 权限即可吊销自身会话
    const logoutRes = await reader.call("/api/v1/auth/logout", { method: "POST" });
    expect(logoutRes?.status).toBe(200);

    const afterLogout = await reader.call("/api/v1/me");
    expect(afterLogout?.status).toBe(401);
    const afterBody = (await afterLogout?.json()) as { error?: { details?: { reason?: string } } };
    expect(afterBody.error?.details?.reason).toBe("SESSION_ENDED");
  });

  it("请求签名边界：重放、篡改、时钟偏差、未绑定公钥与防重放故障关闭（fail-closed）", async () => {
    const { db, rawReq, createSignedClient } = makeHarness();
    const client = await createSignedClient(["mail:read", "mail:write"]);
    const nowSec = Math.floor(Date.parse("2026-12-01T10:00:00.000Z") / 1000);

    // 1. 重放同一 Nonce -> 401 NONCE_REPLAYED
    const replaySig = await signRequestHeaders({
      method: "GET",
      target: "/api/v1/me",
      token: client.token,
      privateKey: client.device.privateKey,
      timestamp: String(nowSec),
      nonce: "nonce_replay_fixed_1",
    });
    const first = await rawReq("/api/v1/me", { token: client.token, headers: replaySig });
    expect(first?.status).toBe(200);
    const second = await rawReq("/api/v1/me", { token: client.token, headers: replaySig });
    expect(second?.status).toBe(401);
    const secondBody = (await second?.json()) as { error?: { details?: { reason?: string } } };
    expect(secondBody.error?.details?.reason).toBe("NONCE_REPLAYED");

    // 2. 篡改请求体 -> 401 SIGNATURE_INVALID
    const tamperSig = await signRequestHeaders({
      method: "POST",
      target: "/api/v1/drafts",
      body: JSON.stringify({ subject: "Original" }),
      token: client.token,
      privateKey: client.device.privateKey,
      timestamp: String(nowSec),
      nonce: "nonce_tamper_00001",
    });
    const tampered = await rawReq("/api/v1/drafts", {
      method: "POST",
      token: client.token,
      headers: { "Content-Type": "application/json", ...tamperSig },
      body: JSON.stringify({ subject: "Tampered" }),
    });
    expect(tampered?.status).toBe(401);
    const tamperedBody = (await tampered?.json()) as { error?: { details?: { reason?: string } } };
    expect(tamperedBody.error?.details?.reason).toBe("SIGNATURE_INVALID");

    // 3. 时钟偏差 -> 401 CLOCK_SKEW + server_time
    const skewSig = await signRequestHeaders({
      method: "GET",
      target: "/api/v1/me",
      token: client.token,
      privateKey: client.device.privateKey,
      timestamp: String(nowSec - 600),
      nonce: "nonce_skew_0000001",
    });
    const skewRes = await rawReq("/api/v1/me", { token: client.token, headers: skewSig });
    expect(skewRes?.status).toBe(401);
    const skewBody = (await skewRes?.json()) as {
      error?: { details?: { reason?: string; metadata?: { server_time?: string } } };
    };
    expect(skewBody.error?.details?.reason).toBe("CLOCK_SKEW");
    expect(skewBody.error?.details?.metadata?.server_time).toBe(String(nowSec));

    // 4. 未绑定公钥 -> 401 DEVICE_BINDING_REQUIRED
    await db
      .prepare("UPDATE api_tokens SET device_public_key = NULL WHERE id = ?")
      .bind(client.id)
      .run();
    const unboundRes = await client.call("/api/v1/me");
    expect(unboundRes?.status).toBe(401);
    const unboundBody = (await unboundRes?.json()) as { error?: { details?: { reason?: string } } };
    expect(unboundBody.error?.details?.reason).toBe("DEVICE_BINDING_REQUIRED");

    // 5. Nonce 存储故障 -> 503 SIGNATURE_CHECK_UNAVAILABLE
    const failHarness = makeHarness({
      nonces: {
        async consume() {
          throw new Error("D1 down");
        },
      },
    });
    const failClient = await failHarness.createSignedClient(["mail:read"]);
    const failRes = await failClient.call("/api/v1/me");
    expect(failRes?.status).toBe(503);
    const failBody = (await failRes?.json()) as { error?: { details?: { reason?: string } } };
    expect(failBody.error?.details?.reason).toBe("SIGNATURE_CHECK_UNAVAILABLE");
  });

  it("跟进可完成、重新开启和清除，切换邮箱或阅读状态不改跟进与原始分类", async () => {
    const { store, createSignedClient, dashReq } = makeHarness();
    const { call } = await createSignedClient();
    const id = "aaaaaaaa-1111-4111-8111-111111111111";
    const path = `/api/v1/messages/${id}`;
    await store.save(makeMsg(id, { category: "action_required" }));
    const patch = (body: unknown) =>
      call(path, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    const list = async (status: string) =>
      (await call(`/api/v1/messages?view=all&followUp=${status}`))?.json();
    const original = (await (await call(path))?.json()) as MessageRecord;
    expect(original).toMatchObject({ followUp: "pending", category: "action_required" });
    expect(await list("pending")).toMatchObject({ items: [{ id, followUp: "pending" }] });
    expect((await patch({ followUp: "closed" }))?.status).toBe(422);
    expect((await patch({ followUp: null }))?.status).toBe(422);
    expect((await patch({ expectedFollowUp: "pending", isRead: true }))?.status).toBe(422);
    expect((await patch({ expectedFollowUp: "invalid", followUp: "done" }))?.status).toBe(422);
    expect(
      await (await patch({ expectedFollowUp: "pending", followUp: "done" }))?.json(),
    ).toMatchObject({
      followUp: "done",
      isRead: false,
      action: "forward",
      category: "action_required",
    });
    const conflict = await patch({ expectedFollowUp: "pending", followUp: "none", isRead: true });
    expect(conflict?.status).toBe(409);
    expect(await conflict?.json()).toMatchObject({ error: { code: "CONFLICT" } });
    expect(await list("pending")).toMatchObject({ items: [] });
    expect(await list("done")).toMatchObject({ items: [{ id, followUp: "done" }] });
    const sync = (await (
      await call(`/api/v1/messages/sync?afterSeq=${original.syncSeq}`)
    )?.json()) as {
      updated: MessageRecord[];
      latestSeq: number;
    };
    expect(sync.latestSeq).toBeGreaterThan(original.syncSeq ?? 0);
    expect(sync.updated).toMatchObject([{ id, followUp: "done", isRead: false }]);
    expect(
      await (await patch({ archived: true, isRead: true, isStarred: true }))?.json(),
    ).toMatchObject({
      followUp: "done",
      archivedAt: expect.any(String),
    });
    expect(await (await patch({ followUp: "pending" }))?.json()).toMatchObject({
      followUp: "pending",
      archivedAt: expect.any(String),
      isRead: true,
      isStarred: true,
    });
    expect(await (await patch({ archived: false, action: "inbox" }))?.json()).toMatchObject({
      followUp: "pending",
      archivedAt: null,
      action: "inbox",
    });
    await patch({ followUp: "none" });
    // 看板中旧的「撤销重新开启」不能覆盖另一端刚清除的标记。
    const undo = await dashReq(`/dashboard/api/mailbox/messages/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expectedFollowUp: "pending", followUp: "done" }),
    });
    expect(undo?.status).toBe(409);
    expect(await list("none")).toMatchObject({
      items: [{ id, followUp: "none", category: "action_required" }],
    });
    expect(await (await call(`/api/v1/threads/${id}@example.com`))?.json()).toMatchObject({
      items: [{ id, followUp: "none" }],
    });
  });

  it("普通邮件支持批量跟进，出站拒绝单封修改并跳过批量跟进", async () => {
    const { store, createSignedClient } = makeHarness();
    const { call } = await createSignedClient();
    const id = "aaaaaaaa-1111-4111-8111-111111111111";
    const sent = "bbbbbbbb-2222-4222-8222-222222222222";
    await store.save(makeMsg(id));
    await store.save(
      makeMsg(sent, { direction: "outbound", action: "sent", category: "action_required" }),
    );
    const headers = { "Content-Type": "application/json" };
    for (const body of [
      { followUp: "pending" },
      { snoozedUntil: "2026-12-02T10:00:00Z" },
      { action: "inbox" },
    ]) {
      const res = await call(`/api/v1/messages/${sent}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ ...body, isStarred: true }),
      });
      expect(res?.status).toBe(422);
    }
    for (const [op, followUp, affected, expected] of [
      ["complete_follow_up", "none", 0],
      ["reopen_follow_up", "none", 0],
      ["follow_up", "pending", 1],
      ["follow_up", "pending", 0],
      ["complete_follow_up", "done", 1],
      ["follow_up", "done", 0],
      ["reopen_follow_up", "pending", 1],
      ["clear_follow_up", "none", 1, "pending"],
      ["clear_follow_up", "none", 0, "pending"],
      ["follow_up", "pending", 1],
      ["complete_follow_up", "done", 1],
      ["clear_follow_up", "none", 1, "done"],
    ]) {
      const result = await call("/api/v1/messages/batch", {
        method: "POST",
        headers,
        body: JSON.stringify({
          ids: [sent, id, id],
          op,
          expectedFollowUpById: expected ? { [id]: expected, [sent]: expected } : undefined,
        }),
      });
      expect(await result?.json()).toEqual({ affected });
      const list = await call(`/api/v1/messages?view=all&followUp=${followUp}`);
      expect(await list?.json()).toMatchObject({ items: [{ id, followUp, category: "personal" }] });
    }
    expect(await (await call(`/api/v1/messages/${sent}`))?.json()).toMatchObject({
      action: "sent",
      followUp: "none",
      isStarred: false,
      snoozedUntil: null,
    });
  });

  it("混选清除跟进时逐封比对原状态，保留另一端刚完成或重新跟进的邮件", async () => {
    const { store, createSignedClient, deps } = makeHarness();
    const { call } = await createSignedClient();
    const ids = ["aaaaaaaa", "bbbbbbbb", "cccccccc", "dddddddd"];
    const expected = {
      aaaaaaaa: "pending",
      bbbbbbbb: "done",
      cccccccc: "pending",
      dddddddd: "done",
    } as const;
    for (const [id, followUp] of Object.entries(expected))
      await store.save(makeMsg(id, { followUp }));
    const clear = (expectedFollowUpById?: Record<string, string>) =>
      call("/api/v1/messages/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids, op: "clear_follow_up", expectedFollowUpById }),
      });
    for (const invalid of [
      undefined,
      { aaaaaaaa: "pending" },
      { ...expected, bbbbbbbb: "none" },
      { ...expected, eeeeeeee: "done" },
    ]) {
      expect((await clear(invalid))?.status).toBe(422);
    }
    await deps.mailbox.patch("aaaaaaaa", { followUp: "done" }, deps.now());
    await deps.mailbox.patch("bbbbbbbb", { followUp: "pending" }, deps.now());
    const before = await deps.mailbox.sync(0);
    expect(await (await clear(expected))?.json()).toEqual({ affected: 2 });
    const after = await deps.mailbox.sync(before.latestSeq);
    expect(after.updated.map(({ id }) => id)).toEqual(["cccccccc", "dddddddd"]);
    const live = await Promise.all(ids.map((id) => deps.mailbox.get(id)));
    expect(live.map((m) => m?.followUp)).toEqual(["done", "pending", "none", "none"]);
    expect(await (await clear(expected))?.json()).toEqual({ affected: 0 });
  });

  it("无效提醒整次拒绝，截止时列表、详情、同步和计数一致", async () => {
    const { store, createSignedClient, setNow } = makeHarness();
    const { call } = await createSignedClient();
    const id = "aaaaaaaa-1111-4111-8111-111111111111";
    const path = `/api/v1/messages/${id}`;
    await store.save(makeMsg(id, { category: "action_required" }));
    const snoozedUntil = "2026-12-01T12:00:00Z";
    const patch = (body: unknown) =>
      call(path, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    for (const body of [
      { snoozedUntil: "2026-12-01T10:00:00Z" },
      { snoozedUntil: "2026-12-01T09:59:59Z" },
      { archived: true, snoozedUntil },
      { action: "quarantine", snoozedUntil },
    ]) {
      expect((await patch({ ...body, followUp: "done" }))?.status).toBe(422);
    }
    expect(await (await patch({ snoozedUntil }))?.json()).toMatchObject({
      snoozedUntil: "2026-12-01T12:00:00.000Z",
      followUp: "pending",
    });
    expect(await (await call("/api/v1/counts"))?.json()).toMatchObject({
      generatedAt: "2026-12-01T10:00:00.000Z",
      snoozedCount: 1,
      nextSnoozedUntil: "2026-12-01T12:00:00.000Z",
      totalUnread: 0,
    });
    setNow(snoozedUntil);
    expect(await (await call("/api/v1/counts"))?.json()).toMatchObject({
      generatedAt: "2026-12-01T12:00:00.000Z",
      snoozedCount: 0,
      nextSnoozedUntil: null,
      totalUnread: 1,
    });
    expect(await (await call(path))?.json()).toMatchObject({
      snoozedUntil: null,
      followUp: "pending",
    });
    expect(await (await call("/api/v1/messages?view=focus"))?.json()).toMatchObject({
      items: [{ id, snoozedUntil: null }],
    });
    expect(await (await call("/api/v1/messages?view=snoozed"))?.json()).toMatchObject({
      items: [],
    });
    expect(await (await call("/api/v1/messages/sync"))?.json()).toMatchObject({
      updated: [{ id, snoozedUntil: null }],
    });
  });

  it("支持单调 sync_seq 零漏信同步、看板/App 统一软删除墓碑、Snooze 视图与 HTML 净化防追踪", async () => {
    const { store, r2, dashReq, createSignedClient, setNow } = makeHarness();
    const app = await createSignedClient();

    const m1 = makeMsg("aaaaaaaa-1111-4111-8111-111111111111", {
      action: "forward",
      category: "verification",
      keyInfo: { verificationCode: "839201" },
      summary: "登录验证码 839201",
    });
    await store.save(m1);
    await r2.put(
      m1.rawKey ?? "",
      eml({
        subject: "Your OTP",
        html: '<div onclick="evil()"><script>alert(1)</script><p>Code: 839201</p><img src="https://tracker.evil.com/pixel.gif"><a href="javascript:alert(2)">Click</a></div>',
      }),
    );

    // 首次同步拿到 seq1
    const sync1 = (await (await app.call("/api/v1/messages/sync?afterSeq=0"))?.json()) as {
      updated: { id: string }[];
      latestSeq: number;
    };
    expect(sync1.updated.map((x) => x.id)).toEqual([m1.id]);
    expect(sync1.latestSeq).toBeGreaterThan(0);

    // 模拟一封收到时间很早（07:59）、但 AI 分类耗时后才晚落库的邮件：sync_seq 依然严格递增，绝不漏信！
    const slowAiMail = makeMsg("bbbbbbbb-2222-4222-8222-222222222222", {
      receivedAt: "2026-12-01T07:59:00.000Z",
      updatedAt: "2026-12-01T07:59:00.000Z",
    });
    await store.save(slowAiMail);

    const sync2 = (await (
      await app.call(`/api/v1/messages/sync?afterSeq=${sync1.latestSeq}`)
    )?.json()) as {
      updated: { id: string }[];
      latestSeq: number;
    };
    expect(sync2.updated.map((x) => x.id)).toEqual([slowAiMail.id]);

    // 正文 HTML 净化：剥离 script / onclick / javascript:，默认拦截外部追踪像素
    const bodyRes = await app.call(`/api/v1/messages/${m1.id}/body`);
    const body = (await bodyRes?.json()) as { html: string; hasRemoteImages: boolean };
    expect(body.hasRemoteImages).toBe(true);
    expect(body.html).not.toContain("<script");
    expect(body.html).not.toContain("onclick");
    expect(body.html).not.toContain("javascript:");
    expect(body.html).toContain('data-blocked-src="https://tracker.evil.com/pixel.gif"');

    // Snooze 稍后处理：未到期前从 focus 隐藏并进入 snoozed，到期后自动回到 focus
    await app.call(`/api/v1/messages/${m1.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ snoozedUntil: "2026-12-01T12:00:00.000Z" }),
    });
    const focusDuringSnooze = (await (await app.call("/api/v1/messages?view=focus"))?.json()) as {
      items: { id: string }[];
    };
    expect(focusDuringSnooze.items.map((x) => x.id)).toEqual([slowAiMail.id]);

    const snoozedView = (await (await app.call("/api/v1/messages?view=snoozed"))?.json()) as {
      items: { id: string }[];
    };
    expect(snoozedView.items.map((x) => x.id)).toEqual([m1.id]);

    setNow("2026-12-01T12:01:00.000Z");
    const focusAfterWake = (await (await app.call("/api/v1/messages?view=focus"))?.json()) as {
      items: { id: string }[];
    };
    expect(focusAfterWake.items).toHaveLength(2);

    // Web 看板删除 slowAiMail -> 产生软删除墓碑并清理 R2，App 增量同步立即感知 deletedIds
    const dashDel = await dashReq(`/dashboard/api/messages/${slowAiMail.id}`, {
      method: "DELETE",
    });
    expect(dashDel?.status).toBe(200);

    const sync3 = (await (
      await app.call(`/api/v1/messages/sync?afterSeq=${sync2.latestSeq}`)
    )?.json()) as {
      deletedIds: string[];
    };
    expect(sync3.deletedIds).toEqual([slowAiMail.id]);
  });

  it("附件安全注册（禁止客户端传 r2Key）、抢锁式幂等防双发、已发附件归档与保留策略保护", async () => {
    const { store, r2, mailer, createSignedClient } = makeHarness();
    const app = await createSignedClient();

    // 在 R2 放一封敏感归档邮件，验证客户端无法伪造 attachmentIds / r2Key 偷取
    await r2.put("2026/12/01/secret.eml", new TextEncoder().encode("TOP SECRET"));

    // 含裸 % 的文件名上传不会抛 URIError 500
    const attRes = await app.call("/api/v1/attachments", {
      method: "POST",
      headers: { "Content-Type": "text/plain", "X-Filename": "100%_report.txt" },
      body: "attachment-payload-123",
    });
    expect(attRes?.status).toBe(201);
    const att = (await attRes?.json()) as { id: string; filename: string; r2Key?: string };
    expect(att.filename).toBe("100%_report.txt");
    expect(att.r2Key).toBeUndefined();
    expect(r2.objects.has(`draft-attachments/${att.id}`)).toBe(true);

    // 传入未注册的 attachmentId 返回 404
    const fakeAttSend = await app.call("/api/v1/messages/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        to: [{ address: "bob@example.com" }],
        subject: "Steal",
        textBody: "Try",
        attachmentIds: ["99999999-9999-4999-8999-999999999999"],
      }),
    });
    expect(fakeAttSend?.status).toBe(404);

    // 创建带附件和中文主题的草稿并发送（验证幂等重放、负载冲突检测、已发附件归档、临时 R2 附件清理）
    const draftRes = await app.call("/api/v1/drafts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        to: [{ address: "alice@example.com", name: "Alice, PhD" }],
        subject: "项目进度汇报 100%",
        textBody: "请查收附件。",
        attachmentIds: [att.id],
      }),
    });
    expect(draftRes?.status).toBe(201);
    const draft = (await draftRes?.json()) as { id: string };

    const reserved = JSON.stringify({ id: crypto.randomUUID(), subject: "重复请求" });
    const createReserved = () =>
      app.call("/api/v1/drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: reserved,
      });
    expect((await createReserved())?.status).toBe(201);
    const repeated = await createReserved();
    expect(repeated?.status).toBe(200);
    expect(await repeated?.json()).toMatchObject(JSON.parse(reserved));

    const send1 = await app.call(`/api/v1/drafts/${draft.id}/send`, {
      method: "POST",
      headers: { "Idempotency-Key": "idem-draft-1" },
    });
    expect(send1?.status).toBe(201);
    const sentData = (await send1?.json()) as {
      message: { id: string; messageId: string | null };
    };
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]?.headers).toBeUndefined();
    expect(sentData.message.messageId).toBe("<cf-sent-1@mydomain.com>");

    // 验证 direction=inbound 与 direction=outbound 查询严格隔离
    const inboundAll = (await (
      await app.call("/api/v1/messages?view=all&direction=inbound")
    )?.json()) as { items: { id: string }[] };
    expect(inboundAll.items.some((m) => m.id === sentData.message.id)).toBe(false);

    const outboundSent = (await (
      await app.call("/api/v1/messages?view=sent&direction=outbound")
    )?.json()) as { items: { id: string }[] };
    expect(outboundSent.items.map((m) => m.id)).toContain(sentData.message.id);
    // 临时草稿附件已从 R2 自动清理
    expect(r2.objects.has(`draft-attachments/${att.id}`)).toBe(false);

    // 相同幂等键重放返回 201 且不重发
    const sendReplay = await app.call(`/api/v1/drafts/${draft.id}/send`, {
      method: "POST",
      headers: { "Idempotency-Key": "idem-draft-1" },
    });
    expect(sendReplay?.status).toBe(201);
    expect(sendReplay?.headers.get("X-Idempotency-Replayed")).toBe("true");
    expect(mailer.sent).toHaveLength(1);

    // 相同幂等键篡改不同请求体 -> 422 IDEMPOTENCY_PAYLOAD_MISMATCH
    const mismatch = await app.call(`/api/v1/drafts/${draft.id}/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": "idem-draft-1" },
      body: JSON.stringify({ different: true }),
    });
    expect(mismatch?.status).toBe(422);

    // 打开已发送邮件的 /body 与 /attachments/att-0：附件完整保留在归档 .eml 中！
    const sentBodyRes = await app.call(`/api/v1/messages/${sentData.message.id}/body`);
    expect(sentBodyRes?.status).toBe(200);
    const sentBody = (await sentBodyRes?.json()) as {
      text: string;
      attachments: { id: string; filename: string }[];
    };
    expect(sentBody.text).toContain("请查收附件");
    expect(sentBody.attachments).toHaveLength(1);
    expect(sentBody.attachments[0]?.filename).toBe("100%_report.txt");

    const dlRes = await app.call(
      `/api/v1/messages/${sentData.message.id}/attachments/${sentBody.attachments[0]?.id ?? "att-0"}`,
    );
    expect(dlRes?.status).toBe(200);
    expect(await dlRes?.text()).toBe("attachment-payload-123");

    // 保留策略：purgeBefore 清理过期普通收件，但永久保留已发送（outbound）与标星（is_starred）邮件
    await store.save(
      makeMsg("eeeeeeee-5555-4555-8555-555555555555", {
        receivedAt: "2026-01-01T00:00:00.000Z",
        isStarred: true,
      }),
    );
    await store.save(
      makeMsg("ffffffff-6666-4666-8666-666666666666", {
        receivedAt: "2026-01-01T00:00:00.000Z",
        isStarred: false,
      }),
    );
    await store.purgeBefore(new Date("2026-12-31T00:00:00.000Z"));
    expect((await app.call(`/api/v1/messages/${sentData.message.id}`))?.status).toBe(200);
    expect((await app.call("/api/v1/messages/eeeeeeee-5555-4555-8555-555555555555"))?.status).toBe(
      200,
    );
    expect((await app.call("/api/v1/messages/ffffffff-6666-4666-8666-666666666666"))?.status).toBe(
      404,
    );
  });

  it("支持 D1 辅助三层无 References 会话串联、AI 纠偏与起草", async () => {
    const { deps, store, r2, mailer, createSignedClient } = makeHarness();
    const app = await createSignedClient();

    const emailDeps = {
      config: testConfig(),
      policy: { rules: testRules() },
      classifier: new FakeClassifier(classification()),
      mailer,
      channels: [],
      store,
      archive: {
        async put(k: string, raw: Uint8Array) {
          await r2.put(k, raw);
        },
      },
      logger: silentLogger,
      now: () => new Date("2026-12-01T09:00:00.000Z"),
      newId: () => crypto.randomUUID(),
    };

    // 第 1 封根邮件 <m1@ex.com>
    const out1 = await handleEmail(
      new FakeInbound(eml({ headers: { "Message-ID": "<root1@ex.com>" }, subject: "Thread test" })),
      { ...emailDeps, newId: () => "10000000-0000-4000-8000-000000000001" },
    );
    // 第 2 封回复 <m1@ex.com>
    await handleEmail(
      new FakeInbound(
        eml({
          headers: { "Message-ID": "<reply2@ex.com>", "In-Reply-To": "<root1@ex.com>" },
          subject: "Re: Thread test",
        }),
      ),
      { ...emailDeps, newId: () => "10000000-0000-4000-8000-000000000002" },
    );
    // 第 3 封仅带 In-Reply-To: <reply2@ex.com>（省略 References），通过 D1 查找依然归入同一根会话！
    const out3 = await handleEmail(
      new FakeInbound(
        eml({
          headers: { "Message-ID": "<reply3@ex.com>", "In-Reply-To": "<reply2@ex.com>" },
          subject: "Re: Re: Thread test",
        }),
      ),
      { ...emailDeps, newId: () => "10000000-0000-4000-8000-000000000003" },
    );

    const m1Detail = (await (await app.call(`/api/v1/messages/${out1.id}`))?.json()) as {
      threadId: string;
    };
    const m3Detail = (await (await app.call(`/api/v1/messages/${out3.id}`))?.json()) as {
      threadId: string;
    };
    expect(m3Detail.threadId).toBe(m1Detail.threadId);

    const threadRes = await app.call(`/api/v1/threads/${encodeURIComponent(m1Detail.threadId)}`);
    const thread = (await threadRes?.json()) as { count: number };
    expect(thread.count).toBe(3);

    // 纠偏联动发件人规则
    const fbRes = await app.call(`/api/v1/messages/${out1.id}/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "inbox",
        createSenderRule: { match: "domain", note: "归入普通收件" },
      }),
    });
    expect(fbRes?.status).toBe(200);

    // AI 生成草稿
    const aiRes = await app.call(`/api/v1/messages/${out1.id}/ai-draft`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ instruction: "收到，周三见" }),
    });
    expect(aiRes?.status).toBe(201);
    expect((deps.ai as FakeAiAssistant).lastInput?.instruction).toBe("收到，周三见");
  });

  it("草稿发送校验每组收件人，冲突不投递且不消费幂等键，成功后可重放", async () => {
    const { deps, mailer, dashReq, createSignedClient } = makeHarness();
    const app = await createSignedClient();
    const to = [{ address: "ALICE@example.com", name: "Alice" }];
    const cc = [{ address: "copy@example.com" }];
    const bcc = [{ address: "hidden@example.com" }];
    const draft = await deps.drafts.create({ subject: "Review", to, cc }, deps.now());
    const path = `/drafts/${draft.id}/send`;
    const send = (expectedRecipients: unknown) => ({
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": "same-attempt" },
      body: JSON.stringify({ expectedRecipients }),
    });
    await deps.drafts.update(draft.id, { bcc }, deps.now());
    const conflict = await dashReq(`/dashboard/api/mailbox${path}`, send({ to, cc, bcc: [] }));
    expect(conflict?.status).toBe(409);
    expect(await conflict?.json()).toEqual({
      error: expect.stringContaining("重新打开草稿"),
      reason: "DRAFT_RECIPIENTS_CHANGED",
    });
    const api = `/api/v1${path}`;
    for (const expected of [
      { to: [{ address: "bob@example.com" }], cc, bcc },
      { to, cc: [], bcc },
      { to, cc: bcc, bcc: cc },
      { to, cc, bcc: [...bcc, ...bcc] },
    ]) {
      const denied = await app.call(api, send(expected));
      expect(denied?.status).toBe(409);
      expect(await denied?.json()).toMatchObject({
        error: { code: "CONFLICT", details: { reason: "DRAFT_RECIPIENTS_CHANGED" } },
      });
    }
    expect((await app.call(api, send({ to, cc })))?.status).toBe(422);
    expect((await app.call(api, send({ to, cc, bcc: [{ address: "broken" }] })))?.status).toBe(422);
    expect(mailer.sent).toHaveLength(0);
    expect(await deps.drafts.get(draft.id)).toMatchObject({ to, cc, bcc });

    const reviewed = send({
      to: [{ address: "alice@example.com" }],
      cc: [{ address: "COPY@EXAMPLE.COM" }],
      bcc,
    });
    expect((await app.call(api, reviewed))?.status).toBe(201);
    expect(await deps.drafts.get(draft.id)).toBeNull();
    const replay = await app.call(api, reviewed);
    expect(replay?.status).toBe(201);
    expect(replay?.headers.get("X-Idempotency-Replayed")).toBe("true");
    expect((await app.call(api, send({ to, cc, bcc: [] })))?.status).toBe(422);
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]).toMatchObject({ to, cc, bcc });
  });

  it("Web 看板 /dashboard/api/mailbox 子路由复用全部 AI 邮箱能力并剔除通配 CORS", async () => {
    const { store, mailer, dashReq } = makeHarness();
    const m = makeMsg("77777777-7777-4777-8777-777777777777", {
      summary: "来自客户的报价询问",
      keyInfo: { amount: "$1,200" },
    });
    await store.save(m);

    const listRes = await dashReq("/dashboard/api/mailbox/messages?view=focus");
    expect(listRes?.status).toBe(200);
    expect(listRes?.headers.get("Access-Control-Allow-Origin")).toBeNull();
    const listBody = (await listRes?.json()) as {
      items: { id: string; summary: string; keyInfo: { amount?: string } }[];
    };
    expect(listBody.items[0]?.summary).toBe("来自客户的报价询问");
    expect(listBody.items[0]?.keyInfo.amount).toBe("$1,200");

    const aiDraftRes = await dashReq(`/dashboard/api/mailbox/messages/${m.id}/ai-draft`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ instruction: "确认报价有效", tone: "professional" }),
    });
    expect(aiDraftRes?.status).toBe(201);
    const aiDraftBody = (await aiDraftRes?.json()) as { draft?: { id: string } };
    const draftId = aiDraftBody?.draft?.id ?? "";

    const sendRes = await dashReq(`/dashboard/api/mailbox/drafts/${draftId}/send`, {
      method: "POST",
      headers: { "Idempotency-Key": "web-send-1" },
    });
    expect(sendRes?.status).toBe(201);
    expect(mailer.sent).toHaveLength(1);
  });

  it("remoteImages=auto 调用 AI 快速决策并执行安全硬规则、降级兜底与手动覆盖", async () => {
    const { store, r2, deps, createSignedClient, dashReq } = makeHarness();
    const app = await createSignedClient();
    const fakeAi = deps.ai as FakeAiAssistant;

    type BodyPayload = {
      html: string | null;
      hasRemoteImages: boolean;
      remoteImagesShown: boolean;
      remoteImagesDecision: RemoteImagesDecision | null;
    };

    // 1. 正常来信 + AI 放行 -> 返回 src="..." 且 source=ai
    const normalMsg = makeMsg("88888888-1111-4111-8111-111111111111", {
      rawKey: "2026/12/01/normal.eml",
      category: "notification",
      action: "forward",
    });
    await store.save(normalMsg);
    await r2.put(
      normalMsg.rawKey ?? "",
      eml({
        subject: "Monthly Statement",
        html: '<p>Hello</p><img src="https://cdn.example.com/logo.png" alt="Logo" width="200" height="60">',
      }),
    );

    const autoShow = (await (
      await dashReq(`/dashboard/api/mailbox/messages/${normalMsg.id}/body?remoteImages=auto`)
    )?.json()) as BodyPayload;
    expect(autoShow.hasRemoteImages).toBe(true);
    expect(autoShow.remoteImagesShown).toBe(true);
    expect(autoShow.remoteImagesDecision).toEqual({
      decision: "show",
      source: "ai",
      confidence: 0.92,
    });
    expect(autoShow.html).toContain('src="https://cdn.example.com/logo.png"');
    expect(fakeAi.remoteImageCalls).toHaveLength(1);

    // 2. 手动强制隐藏 (0) 与强制显示 (1) 不调用 AI
    const manualBlock = (await (
      await dashReq(`/dashboard/api/mailbox/messages/${normalMsg.id}/body?remoteImages=0`)
    )?.json()) as BodyPayload;
    expect(manualBlock.remoteImagesShown).toBe(false);
    expect(manualBlock.remoteImagesDecision).toEqual({ decision: "block", source: "manual" });
    expect(manualBlock.html).toContain('data-blocked-src="https://cdn.example.com/logo.png"');
    expect(fakeAi.remoteImageCalls).toHaveLength(1);

    const manualShow = (await (
      await dashReq(`/dashboard/api/mailbox/messages/${normalMsg.id}/body?remoteImages=1`)
    )?.json()) as BodyPayload;
    expect(manualShow.remoteImagesShown).toBe(true);
    expect(manualShow.remoteImagesDecision).toEqual({ decision: "show", source: "manual" });
    expect(fakeAi.remoteImageCalls).toHaveLength(1);

    // 3. 缺省不传 remoteImages 保持向后兼容默认拦截 (source=default)
    const defaultRes = (await (
      await app.call(`/api/v1/messages/${normalMsg.id}/body`)
    )?.json()) as BodyPayload;
    expect(defaultRes.remoteImagesShown).toBe(false);
    expect(defaultRes.remoteImagesDecision).toEqual({ decision: "block", source: "default" });

    // 4. AI 判断拦截 -> 返回 data-blocked-src 且 source=ai
    fakeAi.nextRemoteImageDecision = async () => ({ allow: false, confidence: 0.87 });
    const autoBlock = (await (
      await dashReq(`/dashboard/api/mailbox/messages/${normalMsg.id}/body?remoteImages=auto`)
    )?.json()) as BodyPayload;
    expect(autoBlock.remoteImagesShown).toBe(false);
    expect(autoBlock.remoteImagesDecision).toEqual({
      decision: "block",
      source: "ai",
      confidence: 0.87,
    });
    expect(autoBlock.html).toContain('data-blocked-src="https://cdn.example.com/logo.png"');
    expect(fakeAi.remoteImageCalls).toHaveLength(2);

    // 5. AI 异常超时 -> 静默降级为拦截 (source=fallback)
    fakeAi.nextRemoteImageDecision = async () => {
      throw new Error("timeout");
    };
    const fallbackRes = (await (
      await dashReq(`/dashboard/api/mailbox/messages/${normalMsg.id}/body?remoteImages=auto`)
    )?.json()) as BodyPayload;
    expect(fallbackRes.remoteImagesShown).toBe(false);
    expect(fallbackRes.remoteImagesDecision).toEqual({ decision: "block", source: "fallback" });

    // 6. 拦截/垃圾/钓鱼邮件直接规则拦截，不调用 AI
    const callsBeforeRules = fakeAi.remoteImageCalls.length;
    const spamMsg = makeMsg("88888888-2222-4222-8222-222222222222", {
      rawKey: "2026/12/01/spam.eml",
      category: "phishing",
      action: "quarantine",
    });
    await store.save(spamMsg);
    await r2.put(spamMsg.rawKey ?? "", eml({ html: '<img src="https://evil.example/track.gif">' }));
    const spamRes = (await (
      await dashReq(`/dashboard/api/mailbox/messages/${spamMsg.id}/body?remoteImages=auto`)
    )?.json()) as BodyPayload;
    expect(spamRes.remoteImagesShown).toBe(false);
    expect(spamRes.remoteImagesDecision).toEqual({ decision: "block", source: "rule" });
    expect(fakeAi.remoteImageCalls).toHaveLength(callsBeforeRules);

    // 7. 已发送邮件直接规则放行，不调用 AI
    const sentMsg = makeMsg("88888888-3333-4333-8333-333333333333", {
      rawKey: "2026/12/01/sent.eml",
      direction: "outbound",
      action: "sent",
    });
    await store.save(sentMsg);
    await r2.put(
      sentMsg.rawKey ?? "",
      eml({ html: '<img src="https://cdn.example.com/signature.png">' }),
    );
    const sentRes = (await (
      await dashReq(`/dashboard/api/mailbox/messages/${sentMsg.id}/body?remoteImages=auto`)
    )?.json()) as BodyPayload;
    expect(sentRes.remoteImagesShown).toBe(true);
    expect(sentRes.remoteImagesDecision).toEqual({ decision: "show", source: "rule" });
    expect(fakeAi.remoteImageCalls).toHaveLength(callsBeforeRules);

    // 8. 不含远程图片的邮件跳过 AI 调用
    const plainHtmlMsg = makeMsg("88888888-4444-4444-8444-444444444444", {
      rawKey: "2026/12/01/noimg.eml",
    });
    await store.save(plainHtmlMsg);
    await r2.put(plainHtmlMsg.rawKey ?? "", eml({ html: "<p>Text only</p>" }));
    const noImgRes = (await (
      await dashReq(`/dashboard/api/mailbox/messages/${plainHtmlMsg.id}/body?remoteImages=auto`)
    )?.json()) as BodyPayload;
    expect(noImgRes.hasRemoteImages).toBe(false);
    expect(noImgRes.remoteImagesShown).toBe(false);
    expect(noImgRes.remoteImagesDecision).toBeNull();
    expect(fakeAi.remoteImageCalls).toHaveLength(callsBeforeRules);
  });
});

describe("AI 速览接口", () => {
  it("签名请求必须具备对应读写权限，看板和客户端共用参数检查", async () => {
    const { deps, db, createSignedClient, dashReq, rawReq, now } = makeHarness();
    const reader = await createSignedClient(["mail:read"]);
    const writer = await createSignedClient(["mail:write"]);
    const both = await createSignedClient(["mail:read", "mail:write"]);
    const path = "/api/v1/glance";
    expect((await rawReq(path))?.status).toBe(401);
    expect((await reader.call(path))?.status).toBe(503);
    expect((await writer.call(path))?.status).toBe(403);
    for (const client of [reader, writer]) {
      expect((await client.call(`${path}/refresh`, { method: "POST" }))?.status).toBe(403);
      expect((await client.call(`${path}/todos/aaaaaaaa`, { method: "PATCH" }))?.status).toBe(403);
    }
    deps.glanceRepo = new D1GlanceRepository(db);
    deps.glance = new GlanceService({
      repo: deps.glanceRepo,
      ai: {
        async run() {
          throw new Error("private service details");
        },
      },
      model: "test",
      timezone: "UTC",
      gateway: null,
      config: { enabled: false, windowHours: 24, maxMessages: 50 },
      logger: silentLogger,
      now,
    });
    expect((await reader.call(path))?.status).toBe(200);
    for (const [route, method, body, status] of [
      ["", "POST", {}, 405],
      ["/refresh", "GET", undefined, 405],
      ["/refresh", "POST", { windowHours: 169 }, 422],
      ["/refresh", "POST", { windowHours: 1.5 }, 422],
      ["/refresh", "POST", { hours: 72 }, 422],
      ["/refresh", "POST", { windowHours: 72 }, 200],
      ["/todos/bad", "PATCH", { status: "open" }, 400],
      ["/todos/aaaaaaaa", "PATCH", { status: "invalid" }, 422],
      ["/todos/aaaaaaaa", "PATCH", { status: "open", markMessagesRead: 1 }, 422],
      ["/todos/aaaaaaaa", "PATCH", { status: "open" }, 404],
    ] as const) {
      const init = {
        method,
        headers: { "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      };
      const appRes = await both.call(path + route, init);
      const dashRes = await dashReq(`/dashboard/api/mailbox/glance${route}`, init);
      expect(appRes?.status).toBe(status);
      expect(dashRes?.status).toBe(status);
      expect(dashRes?.headers.has("access-control-allow-origin")).toBe(false);
    }
    const refresh = `${path}/refresh`;
    const invalidMime = await both.call(refresh, {
      method: "POST",
      headers: { "content-type": "application/jsonp" },
      body: "{}",
    });
    expect(invalidMime?.status).toBe(415);
    await deps.store.save(makeMsg("msg1"));
    const failed = await both.call(refresh, { method: "POST" });
    expect(failed?.status).toBe(502);
    expect(await failed?.text()).not.toContain("private service details");
    expect(await (await reader.call(path))?.text()).not.toContain("private service details");
    await db.prepare("DROP TABLE ai_glance_state").run();
    expect((await both.call(refresh, { method: "POST" }))?.status).toBe(500);
  });

  it("草稿共用的附件保留到最后一份草稿取消引用", async () => {
    const { deps, now } = makeHarness();
    const file = { id: "11111111", filename: "a.txt", size: 5, mimeType: "text/plain" };
    await deps.attachments.create({ ...file, r2Key: "uploads/1", createdAt: now().toISOString() });
    const draft = await deps.drafts.create({ attachments: [file] }, now());
    expect(await deps.attachments.deleteMany([file.id])).toEqual([]);
    expect(await deps.attachments.getMany([file.id])).toHaveLength(1);
    await deps.drafts.delete(draft.id);
    expect(await deps.attachments.deleteMany([file.id])).toEqual(["uploads/1"]);
  });
});
