import { D1IdempotencyRepository } from "../api/idempotency-repo";
import { toBase64 } from "../lib/base64";
import type { OutboundProvider, OutboundStatus, OutboundUpdate } from "./schema";

interface Row {
  provider: OutboundProvider;
  encrypted_webhook_secret?: string | null;
  encrypted_key: string | null;
  version: number;
}

function decode(value: string) {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}

async function importKey(value: string) {
  if (!value) return null;
  try {
    const raw = decode(value);
    if (raw.length !== 32) return null;
    return await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  } catch {
    return null;
  }
}

async function seal(value: string, key: CryptoKey, additionalData?: Uint8Array) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(value);
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData }, key, data);
  return toBase64(new Uint8Array([...iv, ...new Uint8Array(encrypted)]));
}

async function unseal(value: string, key: CryptoKey, additionalData?: Uint8Array) {
  const bytes = decode(value);
  const algorithm = { name: "AES-GCM", iv: bytes.subarray(0, 12), additionalData };
  const data = await crypto.subtle.decrypt(algorithm, key, bytes.subarray(12));
  return new TextDecoder().decode(data);
}

// 旧版 API Key 不使用附加数据。通过不同的加密上下文隔离两种凭据。
const webhookContext = new TextEncoder().encode("resend.webhook");

async function credential(
  encrypted: string | null | undefined,
  fallback: string,
  key: CryptoKey | null,
  context?: Uint8Array,
): Promise<{ value: string; source: OutboundStatus["keySource"] }> {
  if (encrypted == null) return { value: fallback, source: fallback ? "worker" : "missing" };
  if (key) {
    try {
      return { value: await unseal(encrypted, key, context), source: "dashboard" };
    } catch {
      // 密钥被替换或记录损坏时不能悄悄使用另一个账号。
    }
  }
  return { value: "", source: "unreadable" };
}

export class OutboundSettings {
  constructor(
    private readonly db: D1Database,
    private readonly defaultProvider: string,
    private readonly workerApiKey: string,
    private readonly encryptionKey: string,
    private readonly workerWebhookSecret = "",
  ) {}

  // 临时授权上下文只存放在加密的 HttpOnly Cookie 中，与持久化凭据隔离。
  async sealSession(value: string, binding: string) {
    const key = await importKey(this.encryptionKey);
    if (!key) throw new Error("Missing outbound encryption key");
    return seal(value, key, new TextEncoder().encode(`resend.oauth:${binding}`));
  }

  async openSession(value: string, binding: string) {
    const key = await importKey(this.encryptionKey);
    if (!key) return null;
    return unseal(value, key, new TextEncoder().encode(`resend.oauth:${binding}`)).catch(
      () => null,
    );
  }

  private async row() {
    return this.db.prepare("SELECT * FROM outbound_settings WHERE id = 1").first<Row>();
  }

  // read() 允许旧部署继续发信。申请 Full access 前必须单独校验 0004、0005 的写入条件。
  async setupReady() {
    try {
      await this.db
        .prepare(
          `SELECT s.id, s.provider, s.version, s.encrypted_key, s.encrypted_webhook_secret,
                d.email_id, d.mail_id, d.message_id, d.created_at
         FROM outbound_settings s, resend_deliveries d WHERE 0`,
        )
        .first();
      return true;
    } catch (error) {
      if (/no such (table|column):/.test(String(error))) return false;
      throw error;
    }
  }

  // 整个邮箱只有一份发信配置。复用 D1 的 pending 占位与过期清理，跨 Worker 互斥。
  async lockSetup() {
    const repo = new D1IdempotencyRepository(this.db);
    const owner = {
      tokenId: "system",
      scope: "resend:setup",
      key: "outbound_settings",
      requestHash: crypto.randomUUID(),
    };
    const now = new Date();
    const ttlSeconds = 300;
    const result = await repo.acquire({ ...owner, now, ttlSeconds });
    if (result.kind !== "acquired") return null;
    return {
      // 每次远程调用上限 10 秒，留出余量。过期的执行者不能再删除被后来者复用的资源。
      active: () => Date.now() < now.getTime() + (ttlSeconds - 30) * 1000,
      release: () => repo.release({ ...owner, ...result }),
    };
  }

  // 先记录再发送 DELETE。即使 Worker 中途退出，旧端点也不会在配置锁过期后立刻被复用。
  async beginHookDeletion(id: string) {
    const repo = new D1IdempotencyRepository(this.db);
    const request = {
      tokenId: "system",
      scope: "resend:delete-webhook",
      key: id,
      requestHash: crypto.randomUUID(),
    };
    const claim = await repo.acquire({ ...request, now: new Date() });
    if (claim.kind !== "acquired") throw new Error("Webhook deletion already pending");
    return () => repo.release({ ...request, ...claim });
  }

  async hookDeletionPending(id: string) {
    return !!(await this.db
      .prepare(
        `SELECT 1 FROM idempotency_keys WHERE token_id = 'system' AND scope = 'resend:delete-webhook'
       AND key = ? AND expires_at > ?`,
      )
      .bind(id, new Date().toISOString())
      .first());
  }

  async read() {
    try {
      return this.resolve(await this.row());
    } catch (error) {
      if (String(error).includes("no such table: outbound_settings")) return this.resolve(null);
      throw error;
    }
  }

  private async resolve(row: Row | null) {
    const provider = row?.provider ?? (this.defaultProvider || "cloudflare");
    const key = await importKey(this.encryptionKey);
    const api = await credential(row?.encrypted_key, this.workerApiKey, key);
    const webhook = await credential(
      row?.encrypted_webhook_secret,
      this.workerWebhookSecret,
      key,
      webhookContext,
    );
    const status: OutboundStatus = {
      provider: provider === "cloudflare" || provider === "resend" ? provider : null,
      canStoreKey: !!key,
      keySource: api.source,
      webhookSource: webhook.source,
      version: row?.version ?? 0,
    };
    return { status, apiKey: api.value, webhookSecret: webhook.value };
  }

  async save(update: OutboundUpdate) {
    try {
      return await this.write(update);
    } catch (error) {
      if (
        /no such table: outbound_settings|(?:no such column: |no column named )encrypted_webhook_secret/.test(
          String(error),
        )
      )
        return "migration";
      throw error;
    }
  }

  private async write(update: OutboundUpdate) {
    const { provider, apiKey, webhookSecret, baseVersion } = update;
    const row = await this.row();
    if ((row?.version ?? 0) !== baseVersion) return "conflict";
    if (provider === "resend" && !apiKey && !(await this.resolve(row)).apiKey) return "missingKey";
    const key = await importKey(this.encryptionKey);
    if ((apiKey || webhookSecret) && !key) return "locked";
    let encrypted = update.clearKey ? null : (row?.encrypted_key ?? null);
    let webhook =
      update.clearWebhook || update.clearKey ? null : (row?.encrypted_webhook_secret ?? null);
    if (key && apiKey) encrypted = await seal(apiKey, key);
    if (key && webhookSecret) webhook = await seal(webhookSecret, key, webhookContext);
    const statement = row
      ? this.db
          .prepare(
            "UPDATE outbound_settings SET provider = ?, encrypted_key = ?, encrypted_webhook_secret = ?, version = version + 1 WHERE id = 1 AND version = ?",
          )
          .bind(provider, encrypted, webhook, baseVersion)
      : this.db
          .prepare(
            "INSERT INTO outbound_settings (id, provider, encrypted_key, encrypted_webhook_secret, version) VALUES (1, ?, ?, ?, 1) ON CONFLICT(id) DO NOTHING",
          )
          .bind(provider, encrypted, webhook);
    return (await statement.run()).meta.changes ? "saved" : "conflict";
  }
}
