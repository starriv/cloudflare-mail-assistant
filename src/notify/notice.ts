import type {
  AuthResult,
  Category,
  Classification,
  Importance,
  MessageRecord,
  ParsedMail,
  Signals,
} from "../domain/types";
import { truncate } from "../lib/text";
import { formatDate, formatDateTime, formatTime } from "../render/format";
import {
  CATEGORY_LABEL,
  CATEGORY_ORDER,
  IMPORTANCE_LABEL,
  resolvedByLabel,
} from "../render/labels";

export interface Fact {
  label: string;
  value: string;
}

export interface SummaryNotice {
  kind: "summary";
  id: string | null;
  category: Category;
  categoryLabel: string;
  importance: Importance;
  importanceLabel: string;
  confidence: number;
  subject: string;
  title: string;
  summary: string;
  keyPoints: string[];
  code: string | null;
  facts: Fact[];
  sender: { name: string | null; address: string } | null;
  envelopeTo: string;
  receivedAt: Date;
  when: string;
  auth: AuthResult;
  spoofWarning: boolean;
  path: string;
  urgent: boolean;
}

export interface SummaryNoticeInput {
  id?: string | null;
  mail: ParsedMail;
  classification: Classification;
  signals: Signals;
  envelopeTo: string;
  receivedAt: Date;
  timeZone: string;
}

export function toSummaryNotice(input: SummaryNoticeInput): SummaryNotice {
  const { mail, classification: c, signals } = input;
  const code = c.keyInfo.verificationCode ?? mail.otp ?? null;
  const subject = mail.subject || "(无主题)";
  const facts: Fact[] = [];
  if (c.keyInfo.amount) facts.push({ label: "金额", value: c.keyInfo.amount });
  if (c.keyInfo.deadline) facts.push({ label: "截止", value: c.keyInfo.deadline });
  if (c.keyInfo.trackingNumber) facts.push({ label: "单号", value: c.keyInfo.trackingNumber });

  return {
    kind: "summary",
    id: input.id ?? null,
    category: c.category,
    categoryLabel: CATEGORY_LABEL[c.category],
    importance: c.importance,
    importanceLabel: IMPORTANCE_LABEL[c.importance],
    confidence: c.confidence,
    subject,
    title: truncate(
      `${code ? `[验证码 ${code}]` : `[${CATEGORY_LABEL[c.category]}]`} ${subject}`,
      200,
    ),
    summary: c.summary,
    keyPoints: c.keyPoints,
    code,
    facts,
    sender: mail.from ? { name: mail.from.name ?? null, address: mail.from.address } : null,
    envelopeTo: input.envelopeTo,
    receivedAt: input.receivedAt,
    when: formatDateTime(input.receivedAt, input.timeZone),
    auth: signals.auth,
    spoofWarning: signals.auth.dmarc !== "pass",
    path: resolvedByLabel(c.trace?.resolvedBy),
    urgent: Boolean(code) || c.importance === "high",
  };
}

export interface DigestItem {
  id: string;
  time: string;
  sender: string;
  subject: string;
  summary: string | null;
  reason: string;
}

export interface DigestGroup {
  category: Category;
  label: string;
  items: DigestItem[];
}

export interface DigestNotice {
  kind: "digest";
  date: string;
  title: string;
  counts: { forwarded: number; pending: number; quarantined: number };
  modelLine: string;
  groups: DigestGroup[];
  quarantined: DigestItem[];
  forwarded: DigestItem[];
}

export function groupByCategory(records: MessageRecord[]): [Category, MessageRecord[]][] {
  const map = new Map<Category, MessageRecord[]>();
  for (const r of records) {
    const cat = r.category ?? "notification";
    const list = map.get(cat) ?? [];
    list.push(r);
    map.set(cat, list);
  }
  return CATEGORY_ORDER.filter((c) => map.has(c)).map((c) => [c, map.get(c) ?? []]);
}

export function toDigestNotice(
  records: MessageRecord[],
  now: Date,
  timeZone: string,
): DigestNotice {
  const item = (r: MessageRecord): DigestItem => ({
    id: r.id,
    time: formatTime(new Date(r.receivedAt), timeZone),
    sender: r.fromName ? `${r.fromName} <${r.fromAddress}>` : r.fromAddress,
    subject: r.subject || "(无主题)",
    summary: r.summary,
    reason: r.decisionReason,
  });
  const pending = records.filter((r) => r.action === "digest");
  const quarantined = records.filter((r) => r.action === "quarantine");
  const forwarded = records.filter((r) => r.action === "forward");
  const classified = records.filter((r) => r.classifierTrace);
  const escalated = classified.filter((r) => r.classifierTrace?.escalation).length;
  const date = formatDate(now, timeZone);

  return {
    kind: "digest",
    date,
    title: `邮件日报 ${date}：${pending.length} 封待看，${quarantined.length} 封已隔离`,
    counts: {
      forwarded: forwarded.length,
      pending: pending.length,
      quarantined: quarantined.length,
    },
    modelLine: classified.length
      ? `AI 分类 ${classified.length} 封，其中 ${escalated} 封交给通用模型复核。`
      : "",
    groups: groupByCategory(pending).map(([category, items]) => ({
      category,
      label: CATEGORY_LABEL[category],
      items: items.map(item),
    })),
    quarantined: quarantined.map(item),
    forwarded: forwarded.map(item),
  };
}

export type Notice = SummaryNotice | DigestNotice;
