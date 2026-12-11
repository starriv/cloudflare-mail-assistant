import type {
  AuthResult,
  Category,
  Classification,
  Importance,
  ParsedMail,
  Signals,
} from "../domain/types";
import { truncate } from "../lib/text";
import { formatDateTime } from "../render/format";
import { CATEGORY_LABEL, IMPORTANCE_LABEL, resolvedByLabel } from "../render/labels";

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

export type Notice = SummaryNotice;
