import type { Config } from "../src/config";
import type { Classification, MessageRecord, Signals } from "../src/domain/types";
import { silentLogger } from "../src/lib/logger";
import type { EmailDeps } from "../src/pipeline/handle-email";
import { defaultRules } from "../src/policy/defaults";
import type { Rules, SenderRule } from "../src/policy/schema";
import type {
  Classifier,
  InboundEmail,
  Mailer,
  MessageStore,
  OutgoingMail,
  RawArchive,
} from "../src/ports";

export const CF_AUTH = (spf: string, dkim: string, dmarc: string) =>
  `mx.cloudflare.net; dkim=${dkim} header.d=example.com; spf=${spf} smtp.mailfrom=example.com; dmarc=${dmarc} header.from=example.com`;

interface EmlOptions {
  from?: string;
  to?: string;
  subject?: string;
  body?: string;
  html?: string;
  headers?: Record<string, string>;
  auth?: string | null;
}

export function eml(o: EmlOptions = {}): Uint8Array {
  const lines: string[] = [];
  if (o.auth !== null)
    lines.push(`Authentication-Results: ${o.auth ?? CF_AUTH("pass", "pass", "pass")}`);
  for (const [k, v] of Object.entries(o.headers ?? {})) lines.push(`${k}: ${v}`);
  lines.push(
    `From: ${o.from ?? "Alice <alice@example.com>"}`,
    `To: ${o.to ?? "me@mydomain.com"}`,
    `Subject: ${o.subject ?? "Hello"}`,
    "Message-ID: <abc@example.com>",
    "Date: Mon, 30 Nov 2026 08:00:00 +0800",
    "MIME-Version: 1.0",
  );
  if (o.html) {
    lines.push("Content-Type: text/html; charset=utf-8", "", o.html);
  } else {
    lines.push("Content-Type: text/plain; charset=utf-8", "", o.body ?? "Hi there");
  }
  return new TextEncoder().encode(lines.join("\r\n"));
}

export function testConfig(overrides: Partial<Config> = {}): Config {
  return {
    destination: "me@example.com",
    sender: { address: "assistant@mydomain.com", name: "邮件助手" },
    classifierMode: "tiered",
    llmModel: "llm-model",
    clairicModel: "clairic-model",
    escalationConfidence: 0.8,
    clairicMaxBodyChars: 2500,
    aiGateway: null,
    immediateDelivery: "summary",
    spamConfidenceThreshold: 0.8,
    trustedAuthservSuffix: "cloudflare.net",
    maxBodyChars: 6000,
    retentionDays: 30,
    timezone: "Asia/Shanghai",
    maxAttachBytes: 10 * 1024 * 1024,
    maxParseBytes: 15 * 1024 * 1024,
    telegram: null,
    telegramIssue: null,
    dashboardUrl: null,
    ...overrides,
  };
}

export function classification(overrides: Partial<Classification> = {}): Classification {
  return {
    category: "notification",
    importance: "normal",
    confidence: 0.9,
    summary: "GitHub 通知你有新的评论。",
    keyPoints: [],
    keyInfo: {},
    reason: "服务通知",
    ...overrides,
  };
}

export function signals(overrides: Partial<Signals> = {}): Signals {
  return {
    auth: { spf: "pass", dkim: "pass", dmarc: "pass", authservId: "mx.cloudflare.net" },
    senderAddress: "alice@example.com",
    senderDomain: "example.com",
    allowlisted: false,
    allowlistSpoofSuspected: false,
    blocklisted: false,
    senderRule: null,
    bulk: false,
    ...overrides,
  };
}

export class FakeInbound implements InboundEmail {
  forwarded: { to: string; headers?: Record<string, string> }[] = [];
  failForward = false;
  constructor(
    private readonly raw: Uint8Array,
    readonly envelopeFrom = "alice@example.com",
    readonly envelopeTo = "me@mydomain.com",
  ) {}
  get rawSize() {
    return this.raw.byteLength;
  }
  async readRaw() {
    return this.raw;
  }
  async forward(to: string, headers?: Record<string, string>) {
    if (this.failForward) throw new Error("forward failed");
    this.forwarded.push({ to, ...(headers ? { headers } : {}) });
  }
}

const ALLOWED_CUSTOM_HEADERS = new Set(["in-reply-to", "references"]);

export class FakeMailer implements Mailer {
  sent: OutgoingMail[] = [];
  fail = false;
  async send(mail: OutgoingMail) {
    if (this.fail) throw new Error("send failed");
    if (mail.headers) {
      for (const key of Object.keys(mail.headers)) {
        const lower = key.toLowerCase();
        if (!lower.startsWith("x-") && !ALLOWED_CUSTOM_HEADERS.has(lower)) {
          throw new Error(
            `custom header '${key}' is not allowed. Only whitelisted headers and X-* headers are accepted.`,
          );
        }
      }
    }
    this.sent.push(mail);
    return { messageId: `<cf-sent-${this.sent.length}@mydomain.com>` };
  }
}

export class FakeClassifier implements Classifier {
  calls = 0;
  constructor(
    private readonly result: Classification | Error,
    readonly name = "fake",
  ) {}
  async classify() {
    this.calls++;
    if (this.result instanceof Error) throw this.result;
    return this.result;
  }
}

export class MemoryStore implements MessageStore {
  records = new Map<string, MessageRecord>();
  fail = false;
  async save(r: MessageRecord) {
    if (this.fail) throw new Error("db down");
    this.records.set(r.id, { ...r });
  }
  async listUndigested(limit: number) {
    return [...this.records.values()]
      .filter((r) => r.digestedAt === null)
      .sort((a, b) => a.receivedAt.localeCompare(b.receivedAt))
      .slice(0, limit);
  }
  async markDigested(ids: string[], at: Date) {
    for (const id of ids) {
      const r = this.records.get(id);
      if (r) r.digestedAt = at.toISOString();
    }
  }
  async purgeBefore(cutoff: Date) {
    let n = 0;
    const rawKeys: string[] = [];
    for (const [id, r] of this.records) {
      if (r.digestedAt && r.receivedAt < cutoff.toISOString()) {
        if (r.rawKey) rawKeys.push(r.rawKey);
        this.records.delete(id);
        n++;
      }
    }
    return { purged: n, rawKeys };
  }
}

export class MemoryArchive implements RawArchive {
  objects = new Map<string, Uint8Array>();
  async put(key: string, raw: Uint8Array) {
    this.objects.set(key, raw);
  }
}

export function makeDeps(
  overrides: Partial<EmailDeps> & { classifier?: Classifier } = {},
): EmailDeps & { mailer: FakeMailer; store: MemoryStore; archive: MemoryArchive } {
  let n = 0;
  return {
    config: testConfig(),
    policy: { rules: testRules() },
    classifier: new FakeClassifier(classification()),
    mailer: new FakeMailer(),
    channels: [],
    store: new MemoryStore(),
    archive: new MemoryArchive(),
    logger: silentLogger,
    now: () => new Date("2026-11-30T00:00:00Z"),
    newId: () => `id-${++n}`,
    ...overrides,
  } as EmailDeps & { mailer: FakeMailer; store: MemoryStore; archive: MemoryArchive };
}

export function testRules(overrides: Partial<Rules> = {}): Rules {
  return { ...defaultRules(testConfig()), ...overrides };
}

let ruleSeq = 0;
export function senderRule(overrides: Partial<SenderRule> = {}): SenderRule {
  ruleSeq++;
  return {
    id: `rule${String(ruleSeq).padStart(4, "0")}`,
    enabled: true,
    match: "domain",
    value: "example.com",
    action: "trust",
    note: "",
    ...overrides,
  };
}
