import type { Config } from "../config";
import type { Classification, Decision, MessageRecord, ParsedMail, Signals } from "../domain/types";
import { errorFields, type Logger } from "../lib/logger";
import { parseMail } from "../mail/parse";
import { computeThreadId, makeSnippet } from "../mail/thread";
import { broadcast, type NoticeChannel } from "../notify/channel";
import { toSummaryNotice } from "../notify/notice";
import type { Policy } from "../policy/policy";
import type {
  Classifier,
  DocumentExtractor,
  InboundEmail,
  Mailer,
  MessageStore,
  RawArchive,
} from "../ports";
import { renderSummaryMail } from "../render/summary-mail";
import { fallbackDecision } from "./decide";
import { evaluate } from "./evaluate";

export interface EmailDeps {
  config: Config;
  policy: Pick<Policy, "rules"> & Partial<Pick<Policy, "settings">>;
  classifier: Classifier;
  extractor?: DocumentExtractor;
  mailer: Mailer;
  channels: readonly NoticeChannel[];
  store: MessageStore;
  archive: RawArchive;
  logger: Logger;
  now: () => Date;
  newId: () => string;
}

export type Delivery = "forwarded" | "summary" | "summary+forwarded" | "stored";

export interface Outcome {
  saved: boolean;
  id: string;
  decision: Decision;
  delivery: Delivery;
  classification: Classification | null;
}

export async function handleEmail(inbound: InboundEmail, deps: EmailDeps): Promise<Outcome> {
  const { config } = deps;
  const id = deps.newId();
  const receivedAt = deps.now();
  const log = deps.logger.child({ mailId: id, rawSize: inbound.rawSize });

  const forwardOriginal = async (decision: Decision, recordFallback = false): Promise<Outcome> => {
    await inbound.forward(config.destination, assistantHeaders(decision, null));
    log.info("mail_forwarded", { source: decision.source, reason: decision.reason });
    const saved =
      recordFallback &&
      (await saveBestEffort(deps.store, toFallbackRecord(id, receivedAt, inbound, decision), log));
    return { id, saved, decision, delivery: "forwarded", classification: null };
  };

  if (inbound.rawSize > config.maxParseBytes) {
    log.warn("mail_too_large_to_parse", { maxParseBytes: config.maxParseBytes });
    return forwardOriginal(fallbackDecision("邮件太大，无法解析"), true);
  }

  let raw: Uint8Array;
  let mail: ParsedMail;
  try {
    raw = await inbound.readRaw();
    mail = await parseMail(raw);
  } catch (err) {
    log.warn("parse_failed", errorFields(err));
    return forwardOriginal(fallbackDecision("邮件解析失败"), true);
  }

  const { signals, classification, decision } = await evaluate(mail, inbound.envelopeFrom, {
    config,
    rules: deps.policy.rules,
    classifier: deps.classifier,
    ...(deps.extractor ? { extractor: deps.extractor } : {}),
    requestId: id,
    receivedAt,
    logger: log,
  });
  log.info("decided", { action: decision.action, source: decision.source });

  const rawKey = await archiveRaw(
    deps,
    id,
    receivedAt,
    raw,
    inbound.envelopeFrom,
    signals,
    decision,
    log,
  );

  const parentCandidates = [
    ...(mail.inReplyTo ? [mail.inReplyTo] : []),
    ...(mail.references ?? []),
  ];
  const existingThreadId =
    parentCandidates.length && deps.store.findThreadId
      ? await deps.store.findThreadId(parentCandidates).catch(() => null)
      : null;

  const record = toRecord({
    id,
    receivedAt,
    updatedAt: deps.now(),
    inbound,
    mail,
    signals,
    classification,
    decision,
    rawKey,
    ...(existingThreadId ? { existingThreadId } : {}),
  });

  if (decision.action === "forward") {
    const delivery = await deliverNow({
      inbound,
      deps,
      mail,
      raw,
      signals,
      classification,
      decision,
      receivedAt,
      log,
    });
    const saved = await saveBestEffort(deps.store, record, log);
    if (classification && deps.channels.length) {
      await broadcast(
        deps.channels,
        toSummaryNotice({
          id: saved ? id : null,
          mail,
          classification,
          signals,
          envelopeTo: inbound.envelopeTo,
          receivedAt,
          timeZone: config.timezone,
        }),
        log,
      );
    }
    return { id, saved, decision, delivery, classification };
  }

  try {
    await deps.store.save(record);
  } catch (err) {
    log.error("store_failed", errorFields(err));
    return forwardOriginal(fallbackDecision("保存邮件失败"));
  }
  return { id, saved: true, decision, delivery: "stored", classification };
}

interface DeliverArgs {
  inbound: InboundEmail;
  deps: EmailDeps;
  mail: ParsedMail;
  raw: Uint8Array;
  signals: Signals;
  classification: Classification | null;
  decision: Decision;
  receivedAt: Date;
  log: Logger;
}

async function deliverNow(a: DeliverArgs): Promise<Delivery> {
  const { config } = a.deps;
  const headers = assistantHeaders(a.decision, a.classification);

  if (!a.classification || config.immediateDelivery === "forward") {
    await a.inbound.forward(config.destination, headers);
    return "forwarded";
  }

  const tooLarge = a.raw.byteLength > config.maxAttachBytes;
  const attach = config.immediateDelivery === "summary" && !tooLarge;
  try {
    await a.deps.mailer.send(
      renderSummaryMail({
        mail: a.mail,
        classification: a.classification,
        signals: a.signals,
        envelopeTo: a.inbound.envelopeTo,
        receivedAt: a.receivedAt,
        config,
        ...(attach ? { attachRaw: a.raw } : {}),
      }),
    );
  } catch (err) {
    a.log.warn("summary_send_failed", errorFields(err));
    await a.inbound.forward(config.destination, headers);
    return "forwarded";
  }

  if (!attach) {
    await a.inbound.forward(config.destination, headers);
    return "summary+forwarded";
  }
  return "summary";
}

function assistantHeaders(decision: Decision, c: Classification | null): Record<string, string> {
  return {
    "X-Mail-Assistant-Action": decision.action,
    "X-Mail-Assistant-Source": decision.source,
    ...(c
      ? { "X-Mail-Assistant-Category": c.category, "X-Mail-Assistant-Importance": c.importance }
      : {}),
  };
}

async function archiveRaw(
  deps: EmailDeps,
  id: string,
  at: Date,
  raw: Uint8Array,
  envelopeFrom: string,
  signals: Signals,
  decision: Decision,
  log: Logger,
): Promise<string | null> {
  const key = `${at.toISOString().slice(0, 10).replace(/-/g, "/")}/${id}.eml`;
  try {
    await deps.archive.put(key, raw, {
      action: decision.action,
      senderDomain: signals.senderDomain,
      envelopeFrom: envelopeFrom.toLowerCase(),
    });
    return key;
  } catch (err) {
    log.warn("archive_failed", errorFields(err));
    return null;
  }
}

async function saveBestEffort(store: MessageStore, record: MessageRecord, log: Logger) {
  try {
    await store.save(record);
    return true;
  } catch (err) {
    log.warn("store_failed_after_forward", errorFields(err));
    return false;
  }
}

interface RecordArgs {
  id: string;
  receivedAt: Date;
  updatedAt: Date;
  inbound: InboundEmail;
  mail: ParsedMail;
  signals: Signals;
  classification: Classification | null;
  decision: Decision;
  rawKey: string | null;
  existingThreadId?: string;
}

function toFallbackRecord(
  id: string,
  receivedAt: Date,
  inbound: InboundEmail,
  decision: Decision,
): MessageRecord {
  const iso = receivedAt.toISOString();
  return {
    id,
    receivedAt: iso,
    messageId: null,
    fromAddress: inbound.envelopeFrom.toLowerCase() || "(未知发件人)",
    fromName: null,
    toAddress: inbound.envelopeTo.toLowerCase(),
    subject: "(未解析原文)",
    category: null,
    importance: null,
    confidence: null,
    summary: null,
    keyInfo: {},
    action: decision.action,
    decisionSource: decision.source,
    decisionReason: decision.reason,
    auth: { spf: "unknown", dkim: "unknown", dmarc: "unknown", authservId: null },
    classifierTrace: null,
    rawKey: null,
    senderRuleId: null,
    direction: "inbound",
    threadId: id,
    inReplyTo: null,
    references: [],
    cc: [],
    bcc: [],
    replyTo: null,
    snippet: null,
    hasAttachments: false,
    isRead: false,
    isStarred: false,
    archivedAt: null,
    snoozedUntil: null,
    updatedAt: iso,
    deletedAt: null,
  };
}

function toRecord(a: RecordArgs): MessageRecord {
  const c = a.classification;
  const iso = a.receivedAt.toISOString();
  const references = a.mail.references ?? [];
  const inReplyTo = a.mail.inReplyTo ?? null;
  return {
    id: a.id,
    receivedAt: iso,
    messageId: a.mail.messageId,
    fromAddress: a.signals.senderAddress,
    fromName: a.mail.from?.name ?? null,
    toAddress: a.inbound.envelopeTo.toLowerCase(),
    subject: a.mail.subject,
    category: c?.category ?? null,
    importance: c?.importance ?? null,
    confidence: c?.confidence ?? null,
    summary: c?.summary ?? null,
    keyInfo: c?.keyInfo ?? {},
    action: a.decision.action,
    decisionSource: a.decision.source,
    decisionReason: a.decision.reason,
    auth: a.signals.auth,
    classifierTrace: c?.trace ?? null,
    rawKey: a.rawKey,
    senderRuleId: a.signals.senderRule?.id ?? null,
    direction: "inbound",
    threadId:
      a.existingThreadId ??
      computeThreadId({
        id: a.id,
        messageId: a.mail.messageId,
        inReplyTo,
        references,
      }),
    inReplyTo,
    references,
    cc: a.mail.cc ?? [],
    bcc: [],
    replyTo: a.mail.replyTo?.address ?? null,
    snippet: makeSnippet(a.mail.text),
    hasAttachments: a.mail.attachments.length > 0,
    isRead: false,
    isStarred: false,
    archivedAt: null,
    snoozedUntil: null,
    updatedAt: a.updatedAt.toISOString(),
    deletedAt: null,
  };
}
