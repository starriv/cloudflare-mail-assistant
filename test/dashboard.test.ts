import { describe, expect, it } from "vitest";
import {
  type AccessVerifier,
  CloudflareAccessVerifier,
  LocalDevAccessVerifier,
  normalizeTeamDomain,
} from "../src/dashboard/access";
import { parseMessageQuery, parseStatsQuery } from "../src/dashboard/query";
import type { DashboardRepository, Stats } from "../src/dashboard/repository";
import { tzOffsetMinutes } from "../src/dashboard/repository";
import { type DashboardDeps, handleDashboard } from "../src/dashboard/router";
import type { MessageRecord } from "../src/domain/types";
import { silentLogger } from "../src/lib/logger";

const ALICE = { email: "me@example.com", sub: "u1" };
const fakeAccess: AccessVerifier = {
  async verify(req) {
    return req.headers.get("x-test-user") ? ALICE : null;
  },
};
const NOW = new Date("2026-11-30T12:00:00Z");

const record: MessageRecord = {
  id: "3fc949cd-7867-4880-b087-c59cf99abf12",
  receivedAt: "2026-11-30T08:54:00.000Z",
  messageId: null,
  fromAddress: "a@example.com",
  fromName: "<script>Alice</script>",
  toAddress: "me@mydomain.com",
  subject: "Hello",
  category: "personal",
  importance: "normal",
  confidence: 0.8,
  summary: "摘要",
  keyInfo: {},
  action: "forward",
  decisionSource: "ai",
  decisionReason: "重要或需要处理",
  auth: { spf: "pass", dkim: "pass", dmarc: "pass", authservId: "mx.cloudflare.net" },
  classifierTrace: { resolvedBy: "clairic+llm", escalation: "复核", steps: [] },
  rawKey: "2026/11/30/x.eml",
  senderRuleId: null,
};

const stats: Stats = {
  total: 1,
  unread: 1,
  byAction: { forward: 1, inbox: 0, quarantine: 0 },
  byCategory: [{ category: "personal", count: 1 }],
  byPath: [{ path: "clairic+llm", count: 1 }],
  escalated: 1,
  fallback: 0,
  daily: [{ day: "2026-11-30", action: "forward", count: 1 }],
  glanceSummary: {
    enabled: true,
    status: "idle",
    windowHours: 24,
    windowMaxMessages: 50,
    unreadInWindow: 1,
    openTodos: 0,
    importantCount: 0,
    lastSucceededAt: null,
    updatedAt: null,
    lastError: null,
  },
};

function makeDeps(overrides: Partial<DashboardDeps> = {}) {
  const calls: {
    since?: Date;
    offset?: number;
    listQuery?: unknown;
    deletedIds?: string[];
    deletedRawKeys?: string[];
  } = {};
  const repo: DashboardRepository = {
    async stats(since, offset) {
      calls.since = since;
      calls.offset = offset;
      return stats;
    },
    async list(query) {
      calls.listQuery = query;
      return { items: [record], nextCursor: null };
    },
    async get(id) {
      return id === record.id ? record : null;
    },
    async delete(ids) {
      calls.deletedIds = ids;
      const matched = ids.includes(record.id);
      return {
        deleted: matched ? 1 : 0,
        rawKeys: matched && record.rawKey ? [record.rawKey] : [],
      };
    },
    async ruleHits() {
      return {};
    },
  };
  const deps: DashboardDeps = {
    access: fakeAccess,
    repo,
    raw: {
      get: async () => new Response("raw eml").body,
      delete: async (keys) => {
        calls.deletedRawKeys = keys;
      },
    },
    assets: {
      fetch: async () =>
        new Response("<html>app</html>", { headers: { "Content-Type": "text/html" } }),
    },
    timezone: "Asia/Shanghai",
    logger: silentLogger,
    now: () => NOW,
    ...overrides,
  };
  return { deps, calls };
}

async function authedRequest(path: string, init: RequestInit = {}) {
  return new Request(`https://mail-assistant.example${path}`, {
    ...init,
    headers: { "x-test-user": "1", ...(init.headers ?? {}) },
  });
}

describe("query", () => {
  it("解析并丢弃非法参数", () => {
    const q = parseMessageQuery(
      new URLSearchParams(
        "range=30d&action=quarantine&category=bogus&escalated=1&q=%20bank%20&limit=999",
      ),
    );
    expect(q).toEqual({
      range: "30d",
      action: "quarantine",
      escalated: true,
      q: "bank",
      limit: 50,
    });
    expect(parseStatsQuery(new URLSearchParams("range=1y")).range).toBe("7d");
  });

  it("解析翻页游标", () => {
    const q = parseMessageQuery(new URLSearchParams("cursor=2026-11-30T08:54:00.000Z|abc-1"));
    expect(q.cursor).toEqual({ receivedAt: "2026-11-30T08:54:00.000Z", id: "abc-1" });
    expect(parseMessageQuery(new URLSearchParams("cursor=garbage")).cursor).toBeUndefined();
  });

  it("时区偏移", () => {
    expect(tzOffsetMinutes("Asia/Shanghai", NOW)).toBe(480);
    expect(tzOffsetMinutes("UTC", NOW)).toBe(0);
  });
});

describe("handleDashboard", () => {
  it("重新验证返回 304 时保留可缓存的响应头", async () => {
    const { deps } = makeDeps({
      assets: { fetch: async () => new Response(null, { status: 304 }) },
    });
    const cacheControl = async (path: string) =>
      (await handleDashboard(await authedRequest(path), deps))?.headers.get("Cache-Control");
    expect(await cacheControl("/dashboard/sw.js")).toBe("private, no-cache");
    expect(await cacheControl("/dashboard/assets/index-abcdefgh.js")).toBe(
      "private, max-age=31536000, immutable",
    );
    expect(await cacheControl("/dashboard/messages")).toBe("no-store");
  });

  it.each([
    "sw.js",
    "theme-init.js",
    "manifest.webmanifest",
    "offline/",
    "offline/retry.js",
    "favicon.svg",
    "icons/icon-192.png",
  ])("PWA 资源 %s 需要登录且缓存需重新验证", async (file) => {
    const { deps } = makeDeps();
    const path = `/dashboard/${file}`;
    const denied = await handleDashboard(
      new Request(`https://mail-assistant.example${path}`),
      deps,
    );
    expect(denied?.status).toBe(403);
    expect(denied?.headers.get("Cache-Control")).toBe("no-store");
    const response = await handleDashboard(await authedRequest(path), deps);
    expect(response?.status).toBe(200);
    expect(response?.headers.get("Cache-Control")).toBe("private, no-cache");
    expect(response?.headers.get("Service-Worker-Allowed")).toBeNull();
  });

  it("仅允许同源安装，不缓存身份信息与启动页", async () => {
    const { deps } = makeDeps();
    const response = await handleDashboard(
      await authedRequest("/dashboard/messages?compose=1"),
      deps,
    );
    const csp = response?.headers.get("Content-Security-Policy");
    for (const rule of ["worker-src 'self'", "manifest-src 'self'", "object-src 'none'"])
      expect(csp).toContain(rule);
    expect(response?.headers.get("Cache-Control")).toBe("no-store");
    const me = await handleDashboard(await authedRequest("/dashboard/api/me"), deps);
    expect(me?.headers.get("Cache-Control")).toBe("no-store");
  });

  it("带哈希的构建产物长期缓存，页面本身不缓存", async () => {
    const { deps } = makeDeps();
    const asset = await handleDashboard(
      await authedRequest("/dashboard/assets/index-B7MdroK8.js"),
      deps,
    );
    expect(asset?.headers.get("Cache-Control")).toBe("private, max-age=31536000, immutable");
    const page = await handleDashboard(await authedRequest("/dashboard/"), deps);
    expect(page?.headers.get("Cache-Control")).toBe("no-store");
    expect(page?.headers.get("Content-Security-Policy")).toContain("script-src 'self'");
  });

  it("不处理看板以外的路径", async () => {
    const { deps } = makeDeps();
    expect(await handleDashboard(new Request("https://x/health"), deps)).toBeNull();
  });

  it("未配置 Access 时不可用", async () => {
    const { deps } = makeDeps({ access: null });
    const res = await handleDashboard(new Request("https://x/dashboard/"), deps);
    expect(res?.status).toBe(503);
  });

  it("没有有效 Access 身份时拒绝：页面和 API 都是 403，且不提供任何登录表单", async () => {
    const { deps } = makeDeps();
    const page = await handleDashboard(new Request("https://x/dashboard/"), deps);
    expect(page?.status).toBe(403);
    const html = await page?.text();
    expect(html).not.toContain("<form");
    expect(html).toContain('<a href="">重试</a>');
    expect(page?.headers.get("cache-control")).toBe("no-store");
    expect(page?.headers.get("content-security-policy")).toContain("default-src 'none'");
    const api = await handleDashboard(new Request("https://x/dashboard/api/stats"), deps);
    expect(api?.status).toBe(403);
  });

  it("keeps mailbox data out of the localized Access retry page", async () => {
    const { deps } = makeDeps();
    const res = await handleDashboard(
      new Request("https://x/dashboard/messages?q=private-term", {
        headers: { "Accept-Language": "en-US,en" },
      }),
      deps,
    );
    expect(res?.status).toBe(403);
    const html = await res?.text();
    expect(html).toContain("Try again");
    expect(html).not.toContain("private-term");
    const asset = await handleDashboard(
      new Request("https://x/dashboard/assets/app-12345678.js"),
      deps,
    );
    expect(asset?.headers.get("content-type")).toContain("text/plain");
  });

  it("旧的令牌登录入口已移除", async () => {
    const { deps } = makeDeps();
    const res = await handleDashboard(
      new Request("https://x/dashboard/login", { method: "POST", body: "token=x" }),
      deps,
    );
    expect(res?.status).toBe(403);
  });

  it("返回当前 Access 身份和退出地址", async () => {
    const { deps } = makeDeps();
    const res = await handleDashboard(await authedRequest("/dashboard/api/me"), deps);
    expect(await res?.json()).toEqual({
      email: "me@example.com",
      logoutUrl: "/cdn-cgi/access/logout",
    });
  });

  it("登录后返回页面，带安全头", async () => {
    const { deps } = makeDeps();
    const res = await handleDashboard(await authedRequest("/dashboard/"), deps);
    expect(res?.status).toBe(200);
    expect(res?.headers.get("Content-Security-Policy")).toContain("script-src 'self'");
    expect(res?.headers.get("Cache-Control")).toBe("no-store");
  });

  it("统计按范围和时区查询", async () => {
    const { deps, calls } = makeDeps();
    const res = await handleDashboard(await authedRequest("/dashboard/api/stats?range=1d"), deps);
    expect(await res?.json()).toMatchObject({ range: "1d", total: 1, unread: 1 });
    expect(calls.since?.toISOString()).toBe("2026-11-29T12:00:00.000Z");
    expect(calls.offset).toBe(480);
  });

  it("列表只返回页面需要的字段", async () => {
    const { deps } = makeDeps();
    const res = await handleDashboard(
      await authedRequest("/dashboard/api/messages?action=forward"),
      deps,
    );
    const body = (await res?.json()) as { items: Record<string, unknown>[] };
    expect(body.items[0]).toMatchObject({ id: record.id, path: "clairic+llm", escalated: true });
    expect(body.items[0]).not.toHaveProperty("rawKey");
    expect(body.items[0]).not.toHaveProperty("summary");
  });

  it("详情与原文下载", async () => {
    const { deps } = makeDeps();
    const detail = await handleDashboard(
      await authedRequest(`/dashboard/api/messages/${record.id}`),
      deps,
    );
    expect(await detail?.json()).toMatchObject({ summary: "摘要", hasRaw: true });
    const raw = await handleDashboard(
      await authedRequest(`/dashboard/api/messages/${record.id}/raw`),
      deps,
    );
    expect(raw?.headers.get("Content-Type")).toBe("message/rfc822");
    expect(await raw?.text()).toBe("raw eml");
    const missing = await handleDashboard(
      await authedRequest("/dashboard/api/messages/deadbeef-0000"),
      deps,
    );
    expect(missing?.status).toBe(404);
  });

  it("数据层出错时返回 500，不泄露错误细节", async () => {
    const { deps } = makeDeps();
    deps.repo.stats = async () => {
      throw new Error("D1_ERROR: secret detail");
    };
    const res = await handleDashboard(await authedRequest("/dashboard/api/stats"), deps);
    expect(res?.status).toBe(500);
    expect(await res?.text()).not.toContain("secret detail");
  });

  it("写请求必须同源，只读接口不接受写方法", async () => {
    const { deps } = makeDeps();
    const crossSite = await handleDashboard(
      await authedRequest("/dashboard/api/stats", {
        method: "POST",
        headers: { origin: "https://evil.example" },
      }),
      deps,
    );
    expect(crossSite?.status).toBe(403);
    const noOrigin = await handleDashboard(
      await authedRequest("/dashboard/api/stats", { method: "POST" }),
      deps,
    );
    expect(noOrigin?.status).toBe(403);
    const sameSite = await handleDashboard(
      await authedRequest("/dashboard/api/stats", {
        method: "POST",
        headers: { origin: "https://mail-assistant.example" },
      }),
      deps,
    );
    expect(sameSite?.status).toBe(405);
    const del = await handleDashboard(
      await authedRequest("/dashboard/api/rules", {
        method: "DELETE",
        headers: { origin: "https://mail-assistant.example" },
      }),
      deps,
    );
    expect(del?.status).toBe(405);
    const patch = await handleDashboard(
      await authedRequest("/dashboard/api/rules", { method: "PATCH" }),
      deps,
    );
    expect(patch?.status).toBe(405);
  });

  it("规则和设置页面返回同一个单页应用", async () => {
    const seen: string[] = [];
    const { deps } = makeDeps({
      assets: {
        fetch: async (req: Request) => {
          seen.push(new URL(req.url).pathname);
          return new Response("<html>app</html>", { headers: { "Content-Type": "text/html" } });
        },
      },
    });
    for (const p of [
      "/dashboard/messages",
      "/dashboard/sent",
      "/dashboard/rules",
      "/dashboard/settings",
      "/dashboard/",
    ]) {
      expect((await handleDashboard(await authedRequest(p), deps))?.status).toBe(200);
    }
    expect(seen).toEqual([
      "/dashboard/",
      "/dashboard/",
      "/dashboard/",
      "/dashboard/",
      "/dashboard/",
    ]);
  });
});

const TEAM = "https://myteam.cloudflareaccess.com";
const AUD = "aud-tag-123";
const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");

async function makeSigner() {
  const pair = (await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as { n: string; e: string };
  const sign = async (claims: Record<string, unknown>, kid = "k1", alg = "RS256") => {
    const data = `${enc({ alg, kid, typ: "JWT" })}.${enc(claims)}`;
    const sig = await crypto.subtle.sign(
      "RSASSA-PKCS1-v1_5",
      pair.privateKey,
      new TextEncoder().encode(data),
    );
    return `${data}.${Buffer.from(sig).toString("base64url")}`;
  };
  return { keys: [{ kid: "k1", kty: "RSA", n: jwk.n, e: jwk.e }], sign };
}

describe("CloudflareAccessVerifier", () => {
  const nowSec = Math.floor(NOW.getTime() / 1000);
  const good = {
    iss: TEAM,
    aud: [AUD],
    exp: nowSec + 3600,
    nbf: nowSec - 10,
    email: "me@example.com",
    sub: "u1",
  };

  async function setup() {
    const signer = await makeSigner();
    let fetches = 0;
    const verifier = new CloudflareAccessVerifier(
      { teamDomain: "myteam", aud: AUD },
      async (url) => {
        fetches++;
        expect(url).toBe(`${TEAM}/cdn-cgi/access/certs`);
        return { keys: signer.keys };
      },
      () => NOW,
    );
    const req = (jwt: string) =>
      new Request("https://x/dashboard/", { headers: { "Cf-Access-Jwt-Assertion": jwt } });
    return { signer, verifier, req, fetches: () => fetches };
  }

  it("接受签名、签发方、受众、有效期都正确的 JWT，并缓存公钥", async () => {
    const { signer, verifier, req, fetches } = await setup();
    expect(await verifier.verify(req(await signer.sign(good)))).toEqual({
      email: "me@example.com",
      sub: "u1",
    });
    await verifier.verify(req(await signer.sign(good)));
    expect(fetches()).toBe(1);
  });

  it("也接受 CF_Authorization cookie", async () => {
    const { signer, verifier } = await setup();
    const jwt = await signer.sign(good);
    const r = new Request("https://x/", { headers: { cookie: `a=b; CF_Authorization=${jwt}` } });
    expect((await verifier.verify(r))?.email).toBe("me@example.com");
  });

  it.each([
    ["过期", { exp: nowSec - 1 }],
    ["受众不符", { aud: ["other-app"] }],
    ["签发方不符", { iss: "https://evil.cloudflareaccess.com" }],
    ["尚未生效", { nbf: nowSec + 3600 }],
    ["缺少邮箱", { email: undefined }],
  ])("拒绝%s的 JWT", async (_name, patch) => {
    const { signer, verifier, req } = await setup();
    expect(await verifier.verify(req(await signer.sign({ ...good, ...patch })))).toBeNull();
  });

  it("拒绝被篡改、别的密钥签名、非 RS256、未知 kid 的 JWT", async () => {
    const { signer, verifier, req } = await setup();
    const jwt = await signer.sign(good);
    const [h, , sig] = jwt.split(".");
    expect(
      await verifier.verify(req(`${h}.${enc({ ...good, email: "attacker@x.com" })}.${sig}`)),
    ).toBeNull();
    const other = await makeSigner();
    expect(await verifier.verify(req(await other.sign(good)))).toBeNull();
    expect(await verifier.verify(req(await signer.sign(good, "k1", "none")))).toBeNull();
    expect(await verifier.verify(req(await signer.sign(good, "unknown-kid")))).toBeNull();
    expect(await verifier.verify(req("not-a-jwt"))).toBeNull();
    expect(await verifier.verify(new Request("https://x/"))).toBeNull();
  });

  it("并发冷启动共享同一次公钥拉取，且未知 kid 在冷却期内不重复拉取", async () => {
    const { signer, verifier, req, fetches } = await setup();
    const valid = req(await signer.sign(good));
    await Promise.all([verifier.verify(valid), verifier.verify(valid), verifier.verify(valid)]);
    expect(fetches()).toBe(1);

    await verifier.verify(req(await signer.sign(good, "forged-kid-1")));
    await verifier.verify(req(await signer.sign(good, "forged-kid-2")));
    expect(fetches()).toBe(1);
  });

  it("团队域名多种写法统一", () => {
    for (const v of [
      "myteam",
      "myteam.cloudflareaccess.com",
      "https://myteam.cloudflareaccess.com/",
    ]) {
      expect(normalizeTeamDomain(v)).toBe(TEAM);
    }
  });
});

describe("LocalDevAccessVerifier", () => {
  const dev = new LocalDevAccessVerifier("dev@example.com");

  it("只放行 localhost 上的请求", async () => {
    expect(await dev.verify(new Request("http://localhost:8790/dashboard/"))).toEqual({
      email: "dev@example.com",
      sub: "local-dev",
    });
    expect(await dev.verify(new Request("http://127.0.0.1:8790/dashboard/"))).not.toBeNull();
  });

  it("线上域名即使误配了也不放行", async () => {
    expect(
      await dev.verify(new Request("https://cloudflare-mail.myteam.workers.dev/dashboard/")),
    ).toBeNull();
    expect(await dev.verify(new Request("https://localhost.evil.example/dashboard/"))).toBeNull();
  });
});

describe("messages delete API", () => {
  const ORIGIN = { Origin: "https://mail-assistant.example" };

  it("单条删除同步清理 D1 与 R2 原文，不存在返回 404，跨站拒绝 403", async () => {
    const { deps, calls } = makeDeps();
    const res = await handleDashboard(
      await authedRequest(`/dashboard/api/messages/${record.id}`, {
        method: "DELETE",
        headers: ORIGIN,
      }),
      deps,
    );
    expect(res?.status).toBe(200);
    expect(await res?.json()).toEqual({ deleted: 1 });
    expect(calls.deletedIds).toEqual([record.id]);
    expect(calls.deletedRawKeys).toEqual([record.rawKey]);

    const missing = await handleDashboard(
      await authedRequest("/dashboard/api/messages/00000000-0000-0000-0000-000000000000", {
        method: "DELETE",
        headers: ORIGIN,
      }),
      deps,
    );
    expect(missing?.status).toBe(404);

    const crossOrigin = await handleDashboard(
      await authedRequest(`/dashboard/api/messages/${record.id}`, {
        method: "DELETE",
        headers: { Origin: "https://evil.example" },
      }),
      deps,
    );
    expect(crossOrigin?.status).toBe(403);
  });

  it("批量删除校验 ID 列表并同步清理 R2 原文", async () => {
    const { deps, calls } = makeDeps();
    const res = await handleDashboard(
      await authedRequest("/dashboard/api/messages/delete", {
        method: "POST",
        headers: { ...ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [record.id] }),
      }),
      deps,
    );
    expect(res?.status).toBe(200);
    expect(await res?.json()).toEqual({ deleted: 1 });
    expect(calls.deletedRawKeys).toEqual([record.rawKey]);

    const empty = await handleDashboard(
      await authedRequest("/dashboard/api/messages/delete", {
        method: "POST",
        headers: { ...ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [] }),
      }),
      deps,
    );
    expect(empty?.status).toBe(400);

    const invalid = await handleDashboard(
      await authedRequest("/dashboard/api/messages/delete", {
        method: "POST",
        headers: { ...ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({ ids: ["not valid!"] }),
      }),
      deps,
    );
    expect(invalid?.status).toBe(400);
  });
});
