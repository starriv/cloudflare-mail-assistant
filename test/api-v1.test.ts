import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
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
import { createDashboardDeps, createEmailDeps, createV1ApiDeps } from "../src/container";
import { type DashboardDeps, handleDashboard } from "../src/dashboard/router";
import { API_SCOPES, type ApiScope, type MessageRecord } from "../src/domain/types";
import { D1GlanceRepository } from "../src/glance/repository";
import { GlanceService } from "../src/glance/service";
import worker from "../src/index";
import { silentLogger } from "../src/lib/logger";
import { OutboundSettings } from "../src/outbound/settings";
import { handleEmail } from "../src/pipeline/handle-email";
import {
  classification,
  eml,
  FakeClassifier,
  FakeInbound,
  FakeMailer,
  makeDeps,
  testConfig,
  testRules,
} from "./helpers";

function createSqliteD1(version = 5): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync("migrations/0001_init.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0002_remove_digest_and_add_ai_glance.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0003_maintenance.sql", "utf8"));
  if (version >= 4) sqlite.exec(readFileSync("migrations/0004_outbound_settings.sql", "utf8"));
  if (version >= 5) sqlite.exec(readFileSync("migrations/0005_resend_webhook.sql", "utf8"));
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
        const returnsRows = rawSql.startsWith("SELECT") || rawSql.includes("RETURNING");
        out.push(returnsRows ? await s.all<T>() : await s.run<T>());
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

function makeHarness(overrides: { nonces?: NonceStore; version?: number } = {}) {
  const db = createSqliteD1(overrides.version);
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
    outbound: async () => ({ provider: "cloudflare", mailer }),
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
    dashboardDeps,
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

describe("主动发信通道", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const message = { to: [{ address: "bob@example.com" }], subject: "Re: 提案", textBody: "收到" };
  const headers = { "Content-Type": "application/json", "Idempotency-Key": "send-1" };
  const resend = { OUTBOUND_PROVIDER: "resend", RESEND_API_KEY: "test-secret" };

  async function setup(vars: Record<string, string | undefined>, version?: number) {
    const h = makeHarness({ version });
    const send = vi.fn(async () => ({ messageId: "<cf@example.com>" }));
    const env: Partial<Env> = {
      DB: h.db,
      MAILER: { send },
      DESTINATION_ADDRESS: "you@example.com",
      SENDER_ADDRESS: "assistant@your-domain.com",
      ...vars,
    };
    h.deps.outbound = (await createV1ApiDeps(env as Env, silentLogger)).outbound;
    const { outbound } = createDashboardDeps(env as Env, silentLogger);
    if (!outbound) throw new Error("Missing dashboard outbound settings");
    h.dashboardDeps.outbound = outbound;
    const http = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("unexpected fetch"));
    const capabilities = async () =>
      (await h.dashReq("/dashboard/api/mailbox/capabilities"))?.json();
    const configure = (data: unknown) =>
      h.dashReq("/dashboard/api/outbound", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
    return { ...h, env, send, http, capabilities, configure };
  }

  const encryption = { OUTBOUND_ENCRYPTION_KEY: btoa("a".repeat(32)) };
  const update = { provider: "resend", apiKey: "re_local_preview", baseVersion: 0 };

  const emailId = "01992a02-50fa-7002-9dfe-67c9a0937490";
  const actual = "<cloud-123@ap-northeast-1.amazonses.com>";
  const webhookSecret = `whsec_${btoa("webhook-test-key-long-enough")}`;
  const sentEvent = {
    type: "email.sent",
    data: { email_id: emailId, message_id: actual, subject: "测试" },
  };
  function webhook(
    env: Partial<Env>,
    event: unknown = sentEvent,
    opts: { delay?: number; tamper?: boolean; wrong?: boolean } = {},
  ) {
    const id = "msg_test";
    const time = Math.floor(Date.now() / 1000) - (opts.delay ?? 0);
    const body = JSON.stringify(event, null, 2);
    const signature = createHmac("sha256", opts.wrong ? "wrong" : atob(webhookSecret.slice(6)))
      .update(`${id}.${time}.${body}`)
      .digest("base64");
    const request = new Request("https://mail.example.com/webhooks/resend", {
      method: "POST",
      body: opts.tamper ? `${body} ` : body,
      headers: {
        "svix-id": id,
        "svix-timestamp": String(time),
        "svix-signature": `v1,${btoa("x".repeat(32))} v1,${signature}`,
      },
    });
    return worker.fetch(
      request as Parameters<typeof worker.fetch>[0],
      env as Env,
      {} as ExecutionContext,
    );
  }

  it("签名密钥单独加密，可清除，不影响现有 API Key", async () => {
    const h = await setup(encryption);
    expect((await h.configure({ ...update, webhookSecret: "whsec_bad" }))?.status).toBe(400);
    const result = await h.configure({ ...update, webhookSecret });
    expect(await result?.json()).toEqual({
      provider: "resend",
      canStoreKey: true,
      keySource: "dashboard",
      webhookSource: "dashboard",
      version: 1,
    });
    const row = await h.db.prepare("SELECT * FROM outbound_settings").first();
    expect(JSON.stringify(row)).not.toContain(webhookSecret);
    expect((await webhook(h.env)).status).toBe(204);
    expect(
      (await h.configure({ provider: "resend", baseVersion: 1, clearWebhook: true }))?.status,
    ).toBe(200);
    expect((await webhook(h.env)).status).toBe(503);
    expect(await h.capabilities()).toMatchObject({
      outboundMail: { enabled: true, provider: "resend" },
    });
  });

  it("拒绝过期或伪造的 Webhook，不处理其他事件、异常 ID 和超大正文", async () => {
    const h = await setup({ ...resend, RESEND_WEBHOOK_SECRET: webhookSecret });
    for (const opts of [{ delay: 310 }, { delay: -360 }, { tamper: true }, { wrong: true }]) {
      expect((await webhook(h.env, sentEvent, opts)).status).toBe(401);
    }
    expect((await webhook(h.env, { ...sentEvent, type: "email.delivered" })).status).toBe(204);
    expect(
      (
        await webhook(h.env, {
          ...sentEvent,
          data: { email_id: emailId, message_id: "<bad@host>\r\nBcc: bad@example.com" },
        })
      ).status,
    ).toBe(400);
    expect((await webhook(h.env, "a".repeat(65537))).status).toBe(413);
    expect(await h.db.prepare("SELECT * FROM resend_deliveries").first()).toBeNull();
  });

  it.each(["before-send", "after-send", "after-reply"])(
    "Resend 首次回复归入原会话，乱序和重复事件都只同步一次 (%s)",
    async (order) => {
      const h = await setup(encryption);
      await h.configure({ ...update, webhookSecret });
      if (order === "before-send") expect((await webhook(h.env)).status).toBe(204);
      h.http.mockResolvedValueOnce(Response.json({ id: emailId }));
      const res = await h.dashReq("/dashboard/api/mailbox/messages/send", {
        method: "POST",
        headers,
        body: JSON.stringify(message),
      });
      expect(res?.status).toBe(201);
      if (!res) throw new Error("No send response");
      const { message: sent } = (await res.json()) as { message: MessageRecord };
      const mailbox = h.deps.mailbox;
      const sync = await mailbox.sync(0);
      if (order === "after-send") expect((await webhook(h.env)).status).toBe(204);
      const incoming = await handleEmail(
        new FakeInbound(
          eml({
            headers: {
              "Message-ID": "<first-reply@example.net>",
              "In-Reply-To": actual,
              References: actual,
            },
          }),
        ),
        makeDeps({ store: h.store, newId: () => crypto.randomUUID() }),
      );
      expect(incoming.saved).toBe(true);
      if (order === "after-reply") {
        expect((await mailbox.get(incoming.id))?.threadId).not.toBe(sent.threadId);
        const seq = (await mailbox.sync(0)).latestSeq;
        await h.configure({ provider: "cloudflare", baseVersion: 1 });
        expect((await webhook(h.env)).status).toBe(204);
        expect((await mailbox.sync(seq)).updated).toHaveLength(2);
      }
      expect((await mailbox.get(sent.id))?.messageId).toBe(actual);
      expect((await mailbox.get(incoming.id))?.threadId).toBe(sent.threadId);
      expect(await mailbox.getThread(sent.id)).toHaveLength(2);
      const current = await mailbox.sync(sync.latestSeq);
      expect((await webhook(h.env)).status).toBe(204);
      expect(
        (
          await webhook(h.env, {
            ...sentEvent,
            data: { email_id: emailId, message_id: "<other@example.org>" },
          })
        ).status,
      ).toBe(204);
      expect((await mailbox.sync(current.latestSeq)).updated).toHaveLength(0);
      expect((await mailbox.get(sent.id))?.messageId).toBe(actual);
    },
  );

  it.each(["before", "after"])("同域别名互发的原信副本与发件归组，回调顺序 %s", async (order) => {
    const h = await setup({ ...resend, RESEND_WEBHOOK_SECRET: webhookSecret });
    const aliases = { fromAddress: "a@mydomain.com", toAddress: "b@mydomain.com" };
    await h.store.save(
      makeMsg("sent", { ...aliases, direction: "outbound", threadId: "original" }),
      emailId,
    );
    if (order === "before") await webhook(h.env);
    await h.store.save(
      makeMsg("copy", { ...aliases, messageId: actual, threadId: actual.slice(1, -1) }),
    );
    if (order === "after") await webhook(h.env);
    expect((await h.deps.mailbox.get("copy"))?.threadId).toBe("original");
    expect(await h.deps.mailbox.getThread("original")).toHaveLength(2);
  });

  it("归档时补查刚到的回调，不修改已删除的发件", async () => {
    const h = await setup({ ...resend, RESEND_WEBHOOK_SECRET: webhookSecret });
    const sent = makeMsg("sent", { direction: "outbound", threadId: "original" });
    await h.store.save(sent, emailId);
    await webhook(h.env);
    await h.store.save(makeMsg("race", { threadId: actual.slice(1, -1), inReplyTo: actual }));
    expect((await h.deps.mailbox.get("race"))?.threadId).toBe("original");
    await h.deps.mailbox.batch(["sent"], "delete", new Date());
    expect(await h.db.prepare("SELECT mail_id FROM resend_deliveries").first()).toBeNull();
    await webhook(h.env);
    expect(await h.db.prepare("SELECT message_id FROM messages WHERE id='sent'").first()).toEqual({
      message_id: null,
    });
  });

  it("网页保存后即时切换发信，密钥加密存储且不回显，仅在主动删除时清除", async () => {
    const h = await setup(encryption);
    const saved = await h.configure(update);
    expect(saved?.status).toBe(200);
    expect(await saved?.json()).toEqual({
      provider: "resend",
      keySource: "dashboard",
      webhookSource: "missing",
      canStoreKey: true,
      version: 1,
    });
    const read = await h.dashReq("/dashboard/api/outbound");
    expect(read?.headers.get("Cache-Control")).toBe("no-store");
    expect(await read?.text()).not.toContain(update.apiKey);
    const stored = async () =>
      h.db
        .prepare("SELECT encrypted_key FROM outbound_settings")
        .first<{ encrypted_key: string | null }>();
    const first = (await stored())?.encrypted_key;
    expect(first).toBeTruthy();
    expect(first).not.toContain(update.apiKey);
    expect((await h.configure({ ...update, baseVersion: 1 }))?.status).toBe(200);
    expect((await stored())?.encrypted_key).not.toBe(first);
    expect((await h.configure({ provider: "cloudflare", baseVersion: 1 }))?.status).toBe(409);
    expect(await h.capabilities()).toMatchObject({
      outboundMail: { provider: "resend", enabled: true },
    });
    const app = await h.createSignedClient();
    h.http.mockResolvedValueOnce(Response.json({ id: "accepted" }));
    const payload = { method: "POST", headers, body: JSON.stringify(message) };
    expect((await app.call("/api/v1/messages/send", payload))?.status).toBe(201);
    expect(new Headers(h.http.mock.calls[0]?.[1]?.headers).get("Authorization")).toBe(
      "Bearer re_local_preview",
    );
    expect(h.send).not.toHaveBeenCalled();
    expect((await h.configure({ provider: "cloudflare", baseVersion: 2 }))?.status).toBe(200);
    expect((await stored())?.encrypted_key).toBeTruthy();
    expect((await h.dashReq("/dashboard/api/mailbox/messages/send", payload))?.status).toBe(201);
    expect(h.send).toHaveBeenCalledOnce();
    expect(h.http).toHaveBeenCalledOnce();
    expect((await h.configure({ provider: "resend", baseVersion: 3 }))?.status).toBe(200);
    expect(await h.capabilities()).toMatchObject({
      outboundMail: { provider: "resend", enabled: true },
    });
    expect(
      (await h.configure({ provider: "cloudflare", baseVersion: 4, clearKey: true }))?.status,
    ).toBe(200);
    expect((await stored())?.encrypted_key).toBeNull();
  });

  it("只允许看板用户同源写入，设备 API 不可配置发信服务", async () => {
    const h = await setup(encryption);
    const url = "https://mail.example.com/dashboard/api/outbound";
    const crossSite = new Request(url, {
      method: "PUT",
      headers: { "x-test-access": "ok", Origin: "https://other.example.com" },
    });
    expect((await handleDashboard(new Request(url), h.dashboardDeps))?.status).toBe(403);
    expect((await handleDashboard(crossSite, h.dashboardDeps))?.status).toBe(403);
    const app = await h.createSignedClient();
    const res = await app.call("/api/v1/outbound", {
      method: "PUT",
      headers,
      body: JSON.stringify(update),
    });
    expect(res?.status).toBe(404);
    expect(await h.capabilities()).toMatchObject({ outboundMail: { provider: "cloudflare" } });
  });

  it("无加密密钥时拒绝写入明文，仍能选用 Worker 已配置的密钥", async () => {
    const h = await setup({ RESEND_API_KEY: "from-env" });
    expect((await h.configure(update))?.status).toBe(503);
    expect((await h.configure({ provider: "resend", baseVersion: 0 }))?.status).toBe(200);
    expect(await h.capabilities()).toMatchObject({
      outboundMail: { provider: "resend", enabled: true },
    });
    const status = await h.dashReq("/dashboard/api/outbound");
    expect(await status?.json()).toEqual({
      provider: "resend",
      keySource: "worker",
      webhookSource: "missing",
      canStoreKey: false,
      version: 1,
    });
  });

  it("拒绝缺失或无效的密钥且不泄露内容", async () => {
    const h = await setup(encryption);
    for (const apiKey of [undefined, "", "re_bad\nvalue", "abc123", `re_${"x".repeat(256)}`]) {
      const res = await h.configure({ ...update, apiKey });
      expect(res?.status).toBe(400);
      if (apiKey) expect(await res?.text()).not.toContain(apiKey);
    }
    expect(await h.capabilities()).toMatchObject({ outboundMail: { provider: "cloudflare" } });
  });

  it("无法解密时停用主动发信，不回退到 Worker 密钥，可重新录入", async () => {
    const h = await setup({ ...encryption, ...resend });
    expect((await h.configure(update))?.status).toBe(200);
    await h.db.prepare("UPDATE outbound_settings SET encrypted_key = 'broken'").run();
    expect(await h.capabilities()).toMatchObject({
      outboundMail: { provider: "resend", enabled: false },
    });
    const res = await h.dashReq("/dashboard/api/mailbox/messages/send", {
      method: "POST",
      headers,
      body: JSON.stringify(message),
    });
    expect(res?.status).toBe(503);
    expect(h.http).not.toHaveBeenCalled();
    expect(h.send).not.toHaveBeenCalled();
    expect((await h.configure({ ...update, baseVersion: 1 }))?.status).toBe(200);
    expect(await h.capabilities()).toMatchObject({
      outboundMail: { provider: "resend", enabled: true },
    });
  });

  it.each([{}, { RESEND_API_KEY: "test-secret" }, { ...resend, OUTBOUND_PROVIDER: "cloudflare" }])(
    "未显式启用 Resend 时保持 Cloudflare 发信（%#）",
    async (vars) => {
      const { capabilities, dashReq, send, http } = await setup(vars);
      expect(await capabilities()).toMatchObject({
        outboundMail: { enabled: true, provider: "cloudflare" },
      });
      const res = await dashReq("/dashboard/api/mailbox/messages/send", {
        method: "POST",
        headers,
        body: JSON.stringify(message),
      });
      expect(res?.status).toBe(201);
      expect(send).toHaveBeenCalledOnce();
      expect(http).not.toHaveBeenCalled();
    },
  );

  it("启用 Resend 后仍由 Cloudflare 发送重点摘要", async () => {
    const { env, send, http } = await setup(resend);
    const inbound = await createEmailDeps(env as Env, silentLogger);
    await inbound.mailer.send({
      from: inbound.config.sender,
      to: { address: inbound.config.destination },
      subject: "摘要",
      text: "通知",
    });
    expect(send).toHaveBeenCalledOnce();
    expect(http).not.toHaveBeenCalled();
  });

  it.each([
    ["resend", " ", "RESEND_API_KEY"],
    ["typo", "test-secret", "OUTBOUND_PROVIDER"],
  ])("配置错误只停用发信，不回退到其他通道（%s）", async (provider, key, field) => {
    const { capabilities, dashReq, http, send } = await setup({
      OUTBOUND_PROVIDER: provider,
      RESEND_API_KEY: key,
    });
    expect(await capabilities()).toMatchObject({ outboundMail: { enabled: false } });
    const res = await dashReq("/dashboard/api/mailbox/messages/send", {
      method: "POST",
      headers,
      body: JSON.stringify(message),
    });
    expect(res?.status).toBe(503);
    expect(await res?.text()).toContain(field);
    expect(send).not.toHaveBeenCalled();
    expect(http).not.toHaveBeenCalled();
  });

  it("启用 Resend 后仍限制发件域名，缺少发件域名时也不能绕过检查", async () => {
    const { deps, createSignedClient, http, capabilities } = await setup(resend);
    const app = await createSignedClient();
    const body = JSON.stringify({ ...message, from: { address: "other@example.org" } });
    const submit = () => app.call("/api/v1/messages/send", { method: "POST", headers, body });
    expect((await submit())?.status).toBe(403);
    deps.sender.address = "";
    expect(await capabilities()).toMatchObject({ outboundMail: { enabled: false } });
    expect((await submit())?.status).toBe(503);
    expect(http).not.toHaveBeenCalled();
  });

  it("请求中断或响应缺少 ID 时不记为已发送，也不自动补发", async () => {
    const { dashReq, send, http, r2 } = await setup(resend);
    const submit = () =>
      dashReq("/dashboard/api/mailbox/messages/send", {
        method: "POST",
        headers,
        body: JSON.stringify(message),
      });
    http.mockRejectedValueOnce(new Error("private failure"));
    const failed = await submit();
    expect(failed?.status).toBe(502);
    expect(await failed?.text()).not.toContain("private failure");
    http.mockResolvedValueOnce(Response.json({}));
    expect((await submit())?.status).toBe(502);
    expect(http).toHaveBeenCalledTimes(2);
    expect(send).not.toHaveBeenCalled();
    expect(r2.objects.size).toBe(0);
  });

  it.each(["messages", "drafts"])(
    "%s 已被 Resend 接收但响应丢失，原键禁止跨通道、跨密钥重发，原账号仍可恢复",
    async (entry) => {
      const h = await setup(encryption);
      await h.configure({ ...update, webhookSecret });
      const app = await h.createSignedClient();
      const draft = entry === "drafts" ? await h.deps.drafts.create(message, h.now()) : null;
      const submit = () =>
        draft
          ? app.call(`/api/v1/drafts/${draft.id}/send`, { method: "POST", headers })
          : app.call("/api/v1/messages/send", {
              method: "POST",
              headers,
              body: JSON.stringify(message),
            });
      let received = 0;
      h.http.mockImplementationOnce(async () => {
        received = (await webhook(h.env)).status;
        throw new Error("response lost");
      });
      const lost = await submit();
      expect(received).toBe(204);
      expect(lost?.status).toBe(502);
      expect(await lost?.json()).toMatchObject({
        error: { details: { reason: "DELIVERY_UNKNOWN" } },
      });
      expect(
        JSON.stringify((await h.db.prepare("SELECT * FROM idempotency_keys").all()).results),
      ).not.toContain(update.apiKey);
      if (draft) expect(await h.deps.drafts.get(draft.id)).not.toBeNull();
      await h.configure({ provider: "cloudflare", baseVersion: 1 });
      const blocked = await submit();
      expect(blocked?.status).toBe(409);
      expect(await blocked?.json()).toMatchObject({
        error: { details: { reason: "DELIVERY_UNKNOWN" } },
      });
      await h.configure({ ...update, apiKey: "re_other", baseVersion: 2 });
      expect((await submit())?.status).toBe(409);
      expect(h.send).not.toHaveBeenCalled();
      expect(h.http).toHaveBeenCalledOnce();
      await h.configure({ ...update, baseVersion: 3 });
      h.http.mockResolvedValueOnce(Response.json({ id: emailId }));
      const sent = await submit();
      expect(sent?.status).toBe(201);
      if (!sent) throw new Error("Missing send response");
      const { message: result } = (await sent.json()) as { message: MessageRecord };
      expect((await h.deps.mailbox.get(result.id))?.messageId).toBe(actual);
      expect((await submit())?.headers.get("X-Idempotency-Replayed")).toBe("true");
      if (draft) expect(await h.deps.drafts.get(draft.id)).toBeNull();
      const keys = h.http.mock.calls.map(([, init]) =>
        new Headers(init?.headers).get("Idempotency-Key"),
      );
      expect(keys[0]).toBeTruthy();
      expect(keys).toEqual([keys[0], keys[0]]);
    },
  );

  it.each(["margin", "expired"])("投递结果未知的重试不能跨过首次幂等窗口（%s）", async (mode) => {
    const h = await setup(resend);
    const submit = () =>
      h.dashReq("/dashboard/api/mailbox/messages/send", {
        method: "POST",
        headers,
        body: JSON.stringify(message),
      });
    h.http.mockRejectedValueOnce(new Error("response lost"));
    expect((await submit())?.status).toBe(502);
    h.setNow("2026-12-02T09:59:00.000Z");
    // 先取得重试资格，在准备好附件时只剩 10 秒，或已超过最初的 24 小时。
    vi.spyOn(h.deps.attachments, "getMany").mockImplementationOnce(async () => {
      h.setNow(mode === "margin" ? "2026-12-02T09:59:50.000Z" : "2026-12-02T10:00:01.000Z");
      return [];
    });
    h.http.mockResolvedValueOnce(Response.json({ id: emailId }));
    const blocked = await submit();
    expect(blocked?.status).toBe(409);
    expect(await blocked?.text()).toContain("待确认");
    expect(h.http).toHaveBeenCalledOnce();
  });

  it.each(["complete", "defer", "release"])(
    "旧请求的 %s 不能影响下一窗口同键同正文的请求",
    async (method) => {
      const h = await setup(resend);
      const repo = h.deps.idempotency;
      const identity = {
        tokenId: "device",
        key: "key",
        scope: "messages:send",
        requestHash: "same",
      };
      const acquire = () => repo.acquire({ ...identity, now: h.now() });
      const first = await acquire();
      if (first.kind !== "acquired") throw new Error("First claim missing");
      await repo.defer({ ...identity, ...first }, "resend:original");
      const retry = await acquire();
      expect(retry).toMatchObject({ kind: "acquired", retryBinding: "resend:original" });
      if (retry.kind !== "acquired") throw new Error("Retry missing");
      h.setNow("2026-12-02T10:00:00.001Z");
      const next = await acquire();
      if (next.kind !== "acquired") throw new Error("New claim missing");
      const old = { ...identity, ...retry };
      if (method === "complete") await repo.complete({ ...old, status: 201, responseJson: "old" });
      if (method === "defer") await repo.defer(old, "resend:stale");
      if (method === "release") await repo.release(old);
      expect(await acquire()).toEqual({ kind: "in_progress" });
      await repo.complete({ ...identity, ...next, status: 201, responseJson: "new" });
      expect(await acquire()).toMatchObject({ kind: "replay", responseJson: "new" });
    },
  );

  it("直发重试后只能清理自己保存的草稿版本，同一毫秒的修改也要保留", async () => {
    const h = makeHarness();
    const drafts = "/dashboard/api/mailbox/drafts";
    const created = await h.dashReq(drafts, {
      method: "POST",
      headers,
      body: JSON.stringify(message),
    });
    const original = (await created?.json()) as { id: string; revision: string };
    const path = `${drafts}/${original.id}`;
    const updated = await h.dashReq(path, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ textBody: "修改后" }),
    });
    const saved = (await updated?.json()) as { revision: string };
    const remove = (revision: string) =>
      h.dashReq(path, { method: "DELETE", headers: { "If-Match": `"${revision}"` } });
    expect((await remove(original.revision))?.status).toBe(412);
    expect((await h.deps.drafts.get(original.id))?.textBody).toBe("修改后");
    expect((await remove(saved.revision))?.status).toBe(200);
    expect(await h.deps.drafts.get(original.id)).toBeNull();
  });

  it("回调只修正草稿会话时，自动清理仍能按保存版本删除", async () => {
    const h = await setup({ ...resend, RESEND_WEBHOOK_SECRET: webhookSecret });
    await h.store.save(makeMsg("sent", { direction: "outbound", threadId: "original" }), emailId);
    const drafts = "/dashboard/api/mailbox/drafts";
    const created = await h.dashReq(drafts, {
      method: "POST",
      headers,
      body: JSON.stringify({ ...message, threadId: actual.slice(1, -1) }),
    });
    if (created?.status !== 201) throw new Error("创建草稿失败");
    const { id, revision } = (await created.json()) as { id: string; revision: string };
    expect((await webhook(h.env)).status).toBe(204);
    expect((await h.deps.drafts.get(id))?.threadId).toBe("original");
    const result = await h.dashReq(`${drafts}/${id}`, {
      method: "DELETE",
      headers: { "If-Match": `"${revision}"` },
    });
    expect(result?.status).toBe(200);
    expect(await h.deps.drafts.get(id)).toBeNull();
  });

  it("清理前读取版本后又发生编辑，数据库仍拒绝删除", async () => {
    const h = makeHarness();
    const drafts = "/dashboard/api/mailbox/drafts";
    const created = await h.dashReq(drafts, {
      method: "POST",
      headers,
      body: JSON.stringify(message),
    });
    if (created?.status !== 201) throw new Error("创建草稿失败");
    const { id, revision } = (await created.json()) as { id: string; revision: string };
    const get = h.deps.drafts.get.bind(h.deps.drafts);
    vi.spyOn(h.deps.drafts, "get").mockImplementationOnce(async () => {
      const before = await get(id);
      await h.deps.drafts.update(id, { subject: "并发修改" }, h.now());
      return before;
    });
    const result = await h.dashReq(`${drafts}/${id}`, {
      method: "DELETE",
      headers: { "If-Match": `"${revision}"` },
    });
    expect(result?.status).toBe(412);
    expect((await get(id))?.subject).toBe("并发修改");
  });

  it.each([false, true])("发信期间另一设备修改的草稿和附件必须保留（重试 %s）", async (retry) => {
    const h = await setup(resend);
    const attachment = {
      id: crypto.randomUUID(),
      filename: "a.txt",
      mimeType: "text/plain",
      size: 1,
    };
    const r2Key = `draft-attachments/${attachment.id}`;
    await h.deps.attachments.create({ ...attachment, r2Key, createdAt: h.now().toISOString() });
    await h.r2.put(r2Key, new Uint8Array([97]));
    const draft = await h.deps.drafts.create({ ...message, attachments: [attachment] }, h.now());
    const submit = () =>
      h.dashReq(`/dashboard/api/mailbox/drafts/${draft.id}/send`, { method: "POST", headers });
    if (retry) {
      h.http.mockRejectedValueOnce(new Error("timeout"));
      expect((await submit())?.status).toBe(502);
    }
    h.http.mockImplementationOnce(async () => {
      // 模拟两个设备的操作发生在同一毫秒。
      await h.deps.drafts.update(draft.id, { textBody: "另一台设备的新正文" }, h.now());
      return Response.json({ id: emailId });
    });
    expect((await submit())?.status).toBe(201);
    expect((await submit())?.headers.get("X-Idempotency-Replayed")).toBe("true");
    expect(await h.deps.drafts.get(draft.id)).toMatchObject({
      textBody: "另一台设备的新正文",
      attachments: [attachment],
    });
    expect(await h.deps.attachments.getMany([attachment.id])).toHaveLength(1);
    expect(h.r2.objects.has(r2Key)).toBe(true);
    expect(h.http).toHaveBeenCalledTimes(retry ? 2 : 1);
  });

  it("回调先到时发送响应与幂等重放均返回已归档的 Message-ID", async () => {
    const h = await setup({ ...resend, RESEND_WEBHOOK_SECRET: webhookSecret });
    expect((await webhook(h.env)).status).toBe(204);
    h.http.mockResolvedValueOnce(Response.json({ id: emailId }));
    const submit = () =>
      h.dashReq("/dashboard/api/mailbox/messages/send", {
        method: "POST",
        headers,
        body: JSON.stringify(message),
      });
    const sent = await submit();
    const replay = await submit();
    expect(replay?.headers.get("X-Idempotency-Replayed")).toBe("true");
    if (!sent) throw new Error("Missing response");
    const { message: result } = (await sent.json()) as { message: MessageRecord };
    const archived = await h.deps.mailbox.get(result.id);
    expect(archived?.messageId).toBe(actual);
    expect(result).toMatchObject({
      messageId: actual,
      threadId: archived?.threadId,
      syncSeq: archived?.syncSeq,
    });
    expect(await replay?.json()).toEqual({ message: result });
    expect(h.http).toHaveBeenCalledOnce();
  });

  it("并发重试只有一个能请求 Resend，重试不延长幂等窗口", async () => {
    const h = await setup(resend);
    const submit = () =>
      h.dashReq("/dashboard/api/mailbox/messages/send", {
        method: "POST",
        headers,
        body: JSON.stringify(message),
      });
    h.http.mockResolvedValueOnce(new Response(null, { status: 409 }));
    expect((await submit())?.status).toBe(502);
    const expiry = () => h.db.prepare("SELECT expires_at FROM idempotency_keys").first();
    const original = await expiry();
    h.setNow("2026-12-01T11:00:00.000Z");
    let concurrent: Response | null = null;
    h.http.mockImplementationOnce(async () => {
      concurrent = await submit();
      return Response.json({ id: emailId });
    });
    expect((await submit())?.status).toBe(201);
    expect(concurrent).toMatchObject({ status: 409 });
    expect(await expiry()).toEqual(original);
    expect(h.http).toHaveBeenCalledTimes(2);
  });

  it("无法记录未知结果时仍保留处理中状态，不允许切换服务补发", async () => {
    const h = await setup({ ...resend, ...encryption });
    vi.spyOn(h.deps.idempotency, "defer").mockRejectedValueOnce(new Error("write failed"));
    const submit = () =>
      h.dashReq("/dashboard/api/mailbox/messages/send", {
        method: "POST",
        headers,
        body: JSON.stringify(message),
      });
    h.http.mockRejectedValueOnce(new Error("timeout"));
    expect((await submit())?.status).toBe(502);
    await h.configure({ provider: "cloudflare", baseVersion: 0 });
    expect((await submit())?.status).toBe(409);
    expect(h.send).not.toHaveBeenCalled();
  });

  it("结果未知后，即使同账号重试被拒绝也不能释放首次投递记录", async () => {
    const h = await setup({ ...resend, ...encryption });
    const submit = () =>
      h.dashReq("/dashboard/api/mailbox/messages/send", {
        method: "POST",
        headers,
        body: JSON.stringify(message),
      });
    h.http.mockResolvedValueOnce(new Response(null, { status: 503 }));
    expect((await submit())?.status).toBe(502);
    h.http.mockResolvedValueOnce(new Response(null, { status: 403 }));
    expect((await submit())?.status).toBe(409);
    await h.configure({ provider: "cloudflare", baseVersion: 0 });
    expect((await submit())?.status).toBe(409);
    expect(h.send).not.toHaveBeenCalled();
  });

  it("明确拒绝允许切换服务后重试，Cloudflare 结果未知时禁止重发", async () => {
    const h = await setup({ ...resend, ...encryption });
    const submit = () =>
      h.dashReq("/dashboard/api/mailbox/messages/send", {
        method: "POST",
        headers,
        body: JSON.stringify(message),
      });
    h.http.mockResolvedValueOnce(new Response(null, { status: 429 }));
    expect((await submit())?.status).toBe(502);
    await h.configure({ provider: "cloudflare", baseVersion: 0 });
    h.send.mockRejectedValueOnce(new Error("timeout"));
    expect((await submit())?.status).toBe(502);
    expect((await submit())?.status).toBe(409);
    expect(h.send).toHaveBeenCalledOnce();
  });

  it("草稿修改后不能用原键重试结果未知的发送", async () => {
    const h = await setup(resend);
    const draft = await h.deps.drafts.create(message, h.now());
    const submit = () =>
      h.dashReq(`/dashboard/api/mailbox/drafts/${draft.id}/send`, { method: "POST", headers });
    h.http.mockResolvedValueOnce(Response.json({}));
    expect((await submit())?.status).toBe(502);
    await h.deps.drafts.update(draft.id, { subject: "changed" }, h.now());
    expect((await submit())?.status).toBe(409);
    expect(h.http).toHaveBeenCalledOnce();
  });

  it("发回复时父邮件因回调重新归组，落库和发送响应都采用最新会话", async () => {
    const h = await setup({ ...resend, RESEND_WEBHOOK_SECRET: webhookSecret });
    await h.store.save(makeMsg("sent", { direction: "outbound", threadId: "original" }), emailId);
    const parent = makeMsg("aabbccdd", {
      threadId: actual.slice(1, -1),
      references: [actual],
      inReplyTo: actual,
    });
    await h.store.save(parent);
    expect((await h.deps.mailbox.get(parent.id))?.threadId).toBe(parent.threadId);
    const childId = crypto.randomUUID();
    h.http.mockImplementationOnce(async () => {
      await webhook(h.env);
      return Response.json({ id: childId });
    });
    const sent = await h.dashReq("/dashboard/api/mailbox/messages/send", {
      method: "POST",
      headers,
      body: JSON.stringify({ ...message, replyToMessageId: parent.id }),
    });
    expect(sent?.status).toBe(201);
    if (!sent) throw new Error("Missing send response");
    const { message: reply } = (await sent.json()) as { message: MessageRecord };
    expect((await h.deps.mailbox.get(parent.id))?.threadId).toBe("original");
    expect((await h.deps.mailbox.get(reply.id))?.threadId).toBe("original");
    expect(reply.threadId).toBe("original");
    await webhook(h.env, {
      type: "email.sent",
      data: { email_id: childId, message_id: "<c@example.com>" },
    });
    expect(await h.deps.mailbox.getThread("original")).toHaveLength(3);
  });

  it.each([3, 4])(
    "D1 仅迁移到 000%i 时授权前提示迁移，不影响默认 Cloudflare 发信",
    async (version) => {
      const h = await setup(encryption, version);
      const start = await h.dashReq("/dashboard/api/outbound/resend/start", {
        method: "POST",
        headers,
        body: JSON.stringify({ baseVersion: 0 }),
      });
      expect(h.http).not.toHaveBeenCalled();
      expect(start?.status).toBe(503);
      expect(await start?.text()).toMatch(/0004.*0005/);
      expect(
        (
          await h.dashReq("/dashboard/api/mailbox/messages/send", {
            method: "POST",
            headers,
            body: JSON.stringify(message),
          })
        )?.status,
      ).toBe(201);
      expect(h.send).toHaveBeenCalledOnce();
    },
  );

  it("签名 API 经 Resend 回复，保留同域发件人、收件人、回复头、附件和本地归档", async () => {
    const { store, createSignedClient, send, http, capabilities } = await setup(resend);
    const app = await createSignedClient();
    const parent = makeMsg("12345678", { references: ["<root@example.com>"] });
    await store.save(parent);
    expect(await capabilities()).toMatchObject({
      outboundMail: { enabled: true, provider: "resend" },
    });
    const upload = await app.call("/api/v1/attachments", {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream", "X-Filename": "a.bin" },
      body: new Uint8Array([0, 255, 128, 1]),
    });
    const attachment = (await upload?.json()) as { id: string };
    const body = JSON.stringify({
      ...message,
      from: { address: "alias@mydomain.com", name: "小明" },
      cc: [{ address: "c@example.com", name: "Lee,\r\nPhD" }],
      bcc: [{ address: "b@example.com" }],
      htmlBody: "<p>收到</p>",
      attachmentIds: [attachment.id],
      replyToMessageId: parent.id,
    });
    const submit = () => app.call("/api/v1/messages/send", { method: "POST", headers, body });
    http.mockResolvedValueOnce(Response.json({ id: "resend-resource-id" }));
    const res = await submit();
    expect(res?.status).toBe(201);
    const result = (await res?.json()) as { message: MessageRecord };
    const sent = result.message;
    expect(sent.threadId).toBe(parent.threadId);
    expect(sent.messageId).toBe(`<${sent.id}@mydomain.com>`);
    expect((await submit())?.headers.get("X-Idempotency-Replayed")).toBe("true");
    expect(http).toHaveBeenCalledOnce();
    const [url, init] = http.mock.calls[0] ?? [];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init?.method).toBe("POST");
    expect(init?.redirect).toBe("manual");
    const requestHeaders = new Headers(init?.headers);
    expect(requestHeaders.get("Authorization")).toBe("Bearer test-secret");
    expect(requestHeaders.get("Idempotency-Key")).toBe(
      await sha256Base64Url(JSON.stringify([app.id, "messages:send", "send-1"])),
    );
    expect(JSON.parse(String(init?.body))).toEqual({
      from: '"小明" <alias@mydomain.com>',
      to: ["bob@example.com"],
      cc: ['"Lee, PhD" <c@example.com>'],
      bcc: ["b@example.com"],
      subject: message.subject,
      text: message.textBody,
      html: "<p>收到</p>",
      headers: {
        "In-Reply-To": parent.messageId,
        References: `<root@example.com> ${parent.messageId}`,
      },
      attachments: [
        { filename: "a.bin", content_type: "application/octet-stream", content: "AP+AAQ==" },
      ],
    });
    expect(send).not.toHaveBeenCalled();
  });

  it("网页草稿发送被拒时隐藏上游错误、保留草稿，重试沿用幂等键", async () => {
    const { deps, now, dashReq, send, http } = await setup(resend);
    const draft = await deps.drafts.create(message, now());
    const submit = () =>
      dashReq(`/dashboard/api/mailbox/drafts/${draft.id}/send`, { method: "POST", headers });
    http.mockResolvedValueOnce(
      Response.json({ message: "domain not verified: private data" }, { status: 403 }),
    );
    const failed = await submit();
    expect(failed?.status).toBe(502);
    const error = await failed?.text();
    expect(error).toContain("Resend");
    expect(error).not.toMatch(/private data|test-secret|Workers Paid/);
    expect(await deps.drafts.get(draft.id)).not.toBeNull();
    http.mockResolvedValueOnce(Response.json({ id: "accepted" }));
    expect((await submit())?.status).toBe(201);
    expect(await deps.drafts.get(draft.id)).toBeNull();
    const keys = http.mock.calls.map(([, init]) =>
      new Headers(init?.headers).get("Idempotency-Key"),
    );
    expect(keys[0]).toBeTruthy();
    expect(keys).toEqual([keys[0], keys[0]]);
    expect(send).not.toHaveBeenCalled();
  });
});

describe("Resend 一次性授权", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  const origin = "https://mail.example.com";
  const path = "/dashboard/api/outbound/resend";
  const endpoint = `${origin}/webhooks/resend`;
  const hookId = "01992a02-50fa-7002-9dfe-67c9a0937490";
  const domainId = "11111111-2222-4333-8444-000000000001";
  const keyId = "11111111-2222-4333-8444-000000000002";
  const hookSecret = `whsec_${btoa("unique signing key for this hook")}`;
  const key = "re_new_sending_only";
  const grant = {
    access_token: "access-oauth",
    refresh_token: "refresh-oauth",
    scope: "full_access",
  };

  function harness(site = origin) {
    const h = makeHarness();
    const settings = new OutboundSettings(h.db, "cloudflare", "", btoa("b".repeat(32)));
    h.dashboardDeps.outbound = settings;
    const http = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("unexpected request"));
    const reply = (data: unknown, status = 200) =>
      http.mockResolvedValueOnce(Response.json(data, { status }));
    function request(url: string, init: RequestInit = {}) {
      return handleDashboard(
        new Request(new URL(url, site), {
          ...init,
          headers: {
            Origin: site,
            "x-test-access": "ok",
            "Content-Type": "application/json",
            ...init.headers,
          },
        }),
        h.dashboardDeps,
      );
    }
    const begin = (baseVersion = 0) =>
      request(`${path}/start`, { method: "POST", body: JSON.stringify({ baseVersion }) });
    async function start(baseVersion = 0) {
      reply({ client_id: "public-id", client_secret: "secret-client" }, 201);
      const response = await begin(baseVersion);
      if (!response) throw new Error("Missing OAuth route");
      expect(response.status).toBe(200);
      const raw = response.headers.get("set-cookie") ?? "";
      expect(raw).toContain("HttpOnly; SameSite=Lax");
      if (site === origin) expect(raw).toContain("Secure; Path=/");
      const cookie = raw.split(";")[0] ?? "";
      const { url } = (await response.json()) as { url: string };
      expect(cookie + url).not.toContain("secret-client");
      const authorization = new URL(url);
      expect(authorization.origin + authorization.pathname).toBe(
        "https://api.resend.com/oauth/authorize",
      );
      const params = authorization.searchParams;
      expect(params.get("scope")).toBe("full_access");
      expect(params.get("code_challenge_method")).toBe("S256");
      expect(params.get("redirect_uri")).toBe(`${site}${path}/callback`);
      const state = params.get("state");
      const callback = async (query = "code=code-test", session = cookie, nonce = state) => {
        const response = await request(`${path}/callback?state=${nonce}&${query}`, {
          headers: { cookie: session },
        });
        expect(response?.status).toBe(303);
        expect(response?.headers.get("set-cookie")).toContain("Max-Age=0");
        expect(response?.headers.get("cache-control")).toBe("no-store");
        return response?.headers.get("location");
      };
      return { callback, challenge: params.get("code_challenge"), cookie };
    }
    const paths = () =>
      http.mock.calls.map(([url, init]) => `${init?.method} ${new URL(String(url)).pathname}`);
    const body = (index: number) => String(http.mock.calls.at(index)?.[1]?.body);
    const domain = () =>
      reply({ data: [{ name: "mydomain.com", status: "verified", id: domainId }] });
    return { ...h, settings, http, reply, request, begin, start, paths, body, domain };
  }

  it("只允许 Access 同源 POST，拒绝指定目标、未加密或非 HTTPS 的外站", async () => {
    const h = harness();
    const post = { method: "POST", body: '{"baseVersion":0}' };
    const denied: Record<string, string>[] = [
      { "x-test-access": "no" },
      { Origin: "https://other.example.com" },
    ];
    for (const headers of denied) {
      expect((await h.request(`${path}/start`, { ...post, headers }))?.status).toBe(403);
    }
    expect(
      (
        await h.request(`${path}/start`, {
          ...post,
          body: '{"baseVersion":0,"endpoint":"https://example.org"}',
        })
      )?.status,
    ).toBe(400);
    expect((await h.begin(7))?.status).toBe(409);
    expect((await h.request(`${path}/start`))?.status).toBe(405);
    const insecure = await h.request(`http://mail.example.com${path}/start`, {
      ...post,
      headers: { Origin: "http://mail.example.com" },
    });
    expect(insecure?.status).toBe(400);
    h.dashboardDeps.outbound = new OutboundSettings(h.db, "cloudflare", "", "");
    expect((await h.begin())?.status).toBe(503);
    expect(h.http).not.toHaveBeenCalled();
  });

  it("取消、伪造状态、换账号与超时均不交换授权码", async () => {
    const h = harness();
    const { callback, cookie } = await h.start();
    expect(await callback("error=access_denied")).toContain("resend=cancelled");
    expect(await callback("error=invalid_scope")).toContain("resend=permission");
    expect(await callback("code=test", cookie, "x".repeat(43))).toContain("resend=expired");
    expect(await callback("code=test", cookie.slice(0, -7))).toContain("resend=expired");
    const access = h.dashboardDeps.access;
    h.dashboardDeps.access = {
      async verify() {
        return { sub: "other", email: "owner@mydomain.com" };
      },
    };
    expect(await callback()).toContain("resend=expired");
    h.dashboardDeps.access = access;
    h.setNow("2026-12-01T10:10:01.000Z");
    expect(await callback()).toContain("resend=expired");
    expect(h.paths()).toEqual(["POST /oauth/register"]);
  });

  it.each(["emails:send", "not_full_access", undefined])(
    "授权范围 %s 不足时撤销授权且保留原密钥",
    async (scope) => {
      const h = harness();
      await h.settings.save({
        provider: "resend",
        apiKey: "re_original",
        webhookSecret: hookSecret,
        baseVersion: 0,
      });
      const original = await h.settings.read();
      const { callback } = await h.start(1);
      h.reply({ ...grant, scope });
      h.http.mockResolvedValueOnce(new Response(null));
      expect(await callback()).toBe("/dashboard/settings?section=outbound&resend=permission");
      expect(h.paths()).toEqual([
        "POST /oauth/register",
        "POST /oauth/token",
        "POST /oauth/revoke",
      ]);
      expect(new URLSearchParams(h.body(-1)).get("token")).toBe(grant.refresh_token);
      expect(await h.settings.read()).toEqual(original);
    },
  );

  it.each([true, false])(
    "自动配置限域发信、加密保存和撤销（已有 Webhook %s）",
    async (existing) => {
      const h = harness();
      const { callback, challenge } = await h.start();
      const hook = {
        id: hookId,
        endpoint,
        events: ["email.sent"],
        status: "enabled",
        signing_secret: hookSecret,
      };
      h.reply(grant);
      h.domain();
      h.reply({
        data: existing
          ? [{ id: hookId, endpoint }]
          : [{ id: keyId, endpoint: "https://elsewhere.test/" }],
      });
      h.reply(existing ? hook : { id: hookId, signing_secret: hookSecret });
      h.reply({ id: keyId, token: key }, 201);
      h.http.mockResolvedValueOnce(new Response(null));
      expect(await callback()).toBe("/dashboard/settings?section=outbound&resend=connected");
      expect(h.paths()).toEqual([
        "POST /oauth/register",
        "POST /oauth/token",
        "GET /domains",
        "GET /webhooks",
        existing ? `GET /webhooks/${hookId}` : "POST /webhooks",
        "POST /api-keys",
        "POST /oauth/revoke",
      ]);
      const exchange = new URLSearchParams(h.body(1));
      expect(await sha256Base64Url(exchange.get("code_verifier") ?? "")).toBe(challenge);
      expect(exchange.get("client_secret")).toBe("secret-client");
      expect(new URLSearchParams(h.body(-1)).get("client_secret")).toBe("secret-client");
      if (!existing) expect(JSON.parse(h.body(4))).toEqual({ endpoint, events: ["email.sent"] });
      expect(JSON.parse(h.body(5))).toMatchObject({
        domain_id: domainId,
        permission: "sending_access",
      });
      expect(
        h.http.mock.calls.every(
          ([url, init]) =>
            new URL(String(url)).origin === "https://api.resend.com" && init?.redirect === "manual",
        ),
      ).toBe(true);
      expect(await h.settings.read()).toMatchObject({
        apiKey: key,
        webhookSecret: hookSecret,
        status: { provider: "resend", version: 1 },
      });
      const stored = await h.db.prepare("SELECT * FROM outbound_settings").first();
      const status = await (await h.dashReq("/dashboard/api/outbound"))?.text();
      for (const secret of [
        key,
        hookSecret,
        grant.access_token,
        grant.refresh_token,
        "secret-client",
      ]) {
        expect(JSON.stringify(stored) + status).not.toContain(secret);
      }
    },
  );

  it("本地授权只配发信，跳过无法接收的公网回调", async () => {
    const h = harness("http://127.0.0.1:8794");
    const { callback } = await h.start();
    h.reply(grant);
    h.domain();
    h.reply({ id: keyId, token: key });
    h.http.mockResolvedValueOnce(new Response(null));
    expect(await callback()).toContain("resend=local");
    expect(h.paths()).toEqual([
      "POST /oauth/register",
      "POST /oauth/token",
      "GET /domains",
      "POST /api-keys",
      "POST /oauth/revoke",
    ]);
    expect(await h.settings.read()).toMatchObject({ apiKey: key, webhookSecret: "" });
  });

  it.each(["domain", "limit", "hook", "conflict"])(
    "失败时不改配置和其他端点，仍撤销授权 (%s)",
    async (reason) => {
      const h = harness();
      const { callback } = await h.start();
      h.reply(grant);
      if (reason === "conflict") await h.settings.save({ provider: "cloudflare", baseVersion: 0 });
      if (reason === "domain")
        h.reply({ data: [{ id: domainId, name: "other.test", status: "verified" }] });
      if (reason === "limit") {
        h.domain();
        h.reply({ data: [] });
        h.reply({ message: "You have reached the webhook endpoint limit of your plan." }, 403);
      }
      if (reason === "hook") {
        h.domain();
        h.reply({ data: [{ endpoint, id: hookId }] });
        h.reply({
          id: hookId,
          endpoint,
          status: "disabled",
          events: ["email.sent"],
          signing_secret: hookSecret,
        });
      }
      h.http.mockResolvedValueOnce(new Response(null));
      const before = await h.settings.read();
      expect(await callback()).toContain(`resend=${reason}`);
      expect(h.paths().at(-1)).toBe("POST /oauth/revoke");
      expect(h.paths()).not.toContain("POST /api-keys");
      expect(h.paths().some((p) => p.startsWith("DELETE"))).toBe(false);
      expect(await h.settings.read()).toEqual(before);
    },
  );

  it.each([
    [200, { deleted: true, id: keyId }, "conflict"],
    [200, { deleted: false, id: keyId }, "cleanup"],
    [200, { deleted: true, id: domainId }, "cleanup"],
    [202, { deleted: true, id: keyId }, "cleanup"],
  ] as const)(
    "保存冲突时只回滚新资源，核实密钥删除结果 %i %j",
    async (status, deletion, result) => {
      const h = harness();
      const { callback } = await h.start();
      h.reply(grant);
      h.domain();
      h.reply({ data: [] });
      h.reply({ id: hookId, signing_secret: hookSecret });
      h.http.mockImplementationOnce(async () => {
        await h.settings.save({ baseVersion: 0, provider: "resend", apiKey: "re_concurrent" });
        return Response.json({ id: keyId, token: key });
      });
      h.reply(deletion, status);
      h.reply({ deleted: true, id: hookId });
      h.http.mockResolvedValueOnce(new Response(null));
      expect(await callback()).toContain(`resend=${result}`);
      expect(h.paths().slice(-3)).toEqual([
        `DELETE /api-keys/${keyId}`,
        `DELETE /webhooks/${hookId}`,
        "POST /oauth/revoke",
      ]);
      expect((await h.settings.read()).apiKey).toBe("re_concurrent");
    },
  );

  it.each([
    [true, 429, "failed"],
    [false, 429, "cleanup"],
    [true, 500, "cleanup"],
    [false, 500, "cleanup"],
  ] as const)(
    "密钥创建异常，只清理刚创建的 Webhook（已有端点 %s，状态 %i）",
    async (existing, status, result) => {
      const h = harness();
      const { callback } = await h.start();
      h.reply(grant);
      h.domain();
      h.reply({ data: existing ? [{ endpoint, id: hookId }] : [] });
      h.reply({
        endpoint,
        id: hookId,
        status: "enabled",
        events: ["email.sent"],
        signing_secret: hookSecret,
      });
      h.reply({ message: "provider failure" }, status);
      if (!existing) h.reply({ message: "could not remove" }, 500);
      h.http.mockResolvedValueOnce(new Response(null));
      expect(await callback()).toContain(`resend=${result}`);
      expect(h.paths().filter((p) => p.startsWith("DELETE"))).toEqual(
        existing ? [] : [`DELETE /webhooks/${hookId}`],
      );
      expect(h.paths().at(-1)).toBe("POST /oauth/revoke");
      expect((await h.settings.read()).status.version).toBe(0);
    },
  );

  it.each(["/oauth/token", "/webhooks", "/api-keys"])(
    "POST %s 响应丢失，明确提示人工核查，不盲删未知资源",
    async (path) => {
      const h = harness();
      const { callback } = await h.start();
      if (path !== "/oauth/token") {
        h.reply(grant);
        h.domain();
        h.reply({ data: [] });
      }
      if (path === "/api-keys") h.reply({ id: hookId, signing_secret: hookSecret });
      h.http.mockRejectedValueOnce(new Error("private response lost"));
      if (path === "/api-keys") h.reply({ deleted: true, id: hookId });
      h.http.mockResolvedValueOnce(new Response(null));
      const result = await callback();
      expect(h.paths()).toContain(`POST ${path}`);
      expect(result).not.toContain("private");
      if (path === "/oauth/token") {
        expect(result).toContain("revoke=failed");
        expect(h.paths()).toHaveLength(2);
      } else {
        expect(result).toContain("resend=cleanup");
        expect(h.paths().at(-1)).toBe("POST /oauth/revoke");
      }
      expect(h.paths().filter((p) => p.startsWith("DELETE"))).toEqual(
        path === "/api-keys" ? [`DELETE /webhooks/${hookId}`] : [],
      );
      expect((await h.settings.read()).status.version).toBe(0);
    },
  );

  it("跨会话并发授权，回滚不能删除另一次成功连接的 Webhook", async () => {
    const h = harness();
    const a = await h.start();
    const b = await h.start();
    let hookExists = false;
    let attempts = 0;
    let resume!: () => void;
    let ready!: () => void;
    const waiting = new Promise<void>((resolve) => {
      ready = resolve;
    });
    const paused = new Promise<void>((resolve) => {
      resume = resolve;
    });
    h.http.mockImplementation(async (url, init) => {
      const route = `${init?.method} ${new URL(String(url)).pathname}`;
      switch (route) {
        case "POST /oauth/token":
          return Response.json(grant);
        case "POST /oauth/revoke":
          return new Response(null);
        case "GET /domains":
          return Response.json({
            data: [{ name: "mydomain.com", status: "verified", id: domainId }],
          });
        case "GET /webhooks":
          return Response.json({ data: hookExists ? [{ id: hookId, endpoint }] : [] });
        case `GET /webhooks/${hookId}`:
          return Response.json({
            id: hookId,
            endpoint,
            status: "enabled",
            events: ["email.sent"],
            signing_secret: hookSecret,
          });
        case "POST /webhooks":
          hookExists = true;
          return Response.json({ id: hookId, signing_secret: hookSecret });
        case `DELETE /webhooks/${hookId}`:
          hookExists = false;
          return Response.json({ object: "webhook", id: hookId, deleted: true });
        case "POST /api-keys":
          if (++attempts !== 1) return Response.json({ id: keyId, token: key });
          ready();
          await paused;
          return new Response(null, { status: 429 });
        default:
          throw new Error(route);
      }
    });
    const first = a.callback();
    await waiting;
    // 另一个 Worker 实例只共享 D1。
    h.dashboardDeps.outbound = new OutboundSettings(h.db, "cloudflare", "", btoa("b".repeat(32)));
    const second = await b.callback();
    resume();
    expect(await first).toContain("resend=failed");
    expect(second).toContain("resend=conflict");
    expect(attempts).toBe(1);
    expect(hookExists).toBe(false);
    const retry = await h.start();
    expect(await retry.callback()).toContain("resend=connected");
    expect(hookExists).toBe(true);
    expect((await h.settings.read()).webhookSecret).toBe(hookSecret);
    expect(h.paths().filter((path) => path === "POST /oauth/revoke")).toHaveLength(3);
  });

  it("回滚 DELETE 超时后隔离待删除 Webhook，锁过期也不能复用旧端点", async () => {
    const h = harness();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const a = await h.start();
      const b = await h.start();
      h.reply(grant);
      h.domain();
      h.reply({ data: [] });
      h.reply({ id: hookId, signing_secret: hookSecret });
      h.reply({}, 429);
      h.http.mockRejectedValueOnce(new Error("DELETE timeout"));
      h.http.mockResolvedValueOnce(new Response(null));
      expect(await a.callback()).toContain("resend=cleanup");
      expect(h.paths()).toContain(`DELETE /webhooks/${hookId}`);
      h.reply(grant);
      h.http.mockResolvedValueOnce(new Response(null));
      expect(await b.callback()).toContain("resend=conflict");
      expect(h.paths().filter((p) => p === "GET /webhooks")).toHaveLength(1);
      vi.setSystemTime(Date.now() + 301_000);
      // DELETE 已被远端接受，但列表仍返回旧端点。
      const c = await h.start();
      h.reply(grant);
      h.domain();
      h.reply({ data: [{ id: hookId, endpoint }] });
      h.http.mockResolvedValueOnce(new Response(null));
      expect(await c.callback()).toContain("resend=cleanup");
      expect(h.paths().filter((p) => p === "POST /api-keys")).toHaveLength(1);
      expect((await h.settings.read()).status.version).toBe(0);
      // 删除生效后重新创建的端点不受影响。
      const d = await h.start();
      h.reply(grant);
      h.domain();
      h.reply({ data: [] });
      h.reply({ id: crypto.randomUUID(), signing_secret: hookSecret });
      h.reply({ id: keyId, token: key });
      h.http.mockResolvedValueOnce(new Response(null));
      expect(await d.callback()).toContain("resend=connected");
      expect((await h.settings.read()).webhookSecret).toBe(hookSecret);
      expect(h.paths().filter((p) => p === "POST /oauth/revoke")).toHaveLength(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it("过期的授权操作不能删除后来者持有的锁", async () => {
    const h = harness();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const first = await h.settings.lockSetup();
      expect(first?.active()).toBe(true);
      vi.setSystemTime(Date.now() + 301_000);
      const next = await h.settings.lockSetup();
      expect(next?.active()).toBe(true);
      expect(first?.active()).toBe(false);
      await first?.release();
      expect(await h.settings.lockSetup()).toBeNull();
      await next?.release();
    } finally {
      vi.useRealTimers();
    }
  });

  it("令牌交换明确被拒时不误报授权残留", async () => {
    const h = harness();
    const { callback } = await h.start();
    h.reply({ error: "invalid_grant" }, 400);
    expect(await callback()).toBe("/dashboard/settings?section=outbound&resend=failed");
    expect(h.paths()).toEqual(["POST /oauth/register", "POST /oauth/token"]);
  });

  it("授权期间 D1 缺失回调表时不再交换令牌", async () => {
    const h = harness();
    const { callback } = await h.start();
    await h.db.prepare("DROP TABLE resend_deliveries").run();
    expect(await callback()).toContain("resend=migration");
    expect(h.paths()).toEqual(["POST /oauth/register"]);
  });

  it("没有刷新令牌时不创建任何资源，并提示检查授权", async () => {
    const h = harness();
    const { callback } = await h.start();
    h.reply({ access_token: "access-oauth", scope: "full_access" });
    expect(await callback()).toBe(
      "/dashboard/settings?section=outbound&resend=failed&revoke=failed",
    );
    expect(h.paths()).toEqual(["POST /oauth/register", "POST /oauth/token"]);
  });

  it("撤销失败会重试并显示警告，禁止回显上游错误和凭据", async () => {
    const h = harness();
    const { callback } = await h.start();
    h.reply({ ...grant, scope: "emails:send" });
    h.http.mockRejectedValue(new Error(grant.refresh_token));
    expect(await callback()).toBe(
      "/dashboard/settings?section=outbound&resend=permission&revoke=failed",
    );
    expect(h.paths().filter((p) => p === "POST /oauth/revoke")).toHaveLength(3);
  });
});
