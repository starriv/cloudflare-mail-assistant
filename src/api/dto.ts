import { pathOf } from "../dashboard/dto";
import { activeSnooze, followUpStatus } from "../domain/message-state";
import type {
  AuthResult,
  Category,
  ClassifierTrace,
  DecisionSource,
  FollowUpStatus,
  Importance,
  KeyInfo,
  MailAddress,
  MessageDirection,
  MessageRecord,
  StoredAction,
} from "../domain/types";

export interface V1MessageSummaryDto {
  id: string;
  syncSeq: number;
  threadId: string;
  direction: MessageDirection;
  receivedAt: string;
  updatedAt: string;
  fromAddress: string;
  fromName: string | null;
  toAddress: string;
  subject: string;
  snippet: string | null;
  summary: string | null;
  keyInfo: KeyInfo;
  category: Category | null;
  importance: Importance | null;
  confidence: number | null;
  action: StoredAction;
  path: string;
  escalated: boolean;
  dmarc: AuthResult["dmarc"];
  hasRaw: boolean;
  hasAttachments: boolean;
  isRead: boolean;
  isStarred: boolean;
  followUp: FollowUpStatus;
  archivedAt: string | null;
  snoozedUntil: string | null;
}

export interface V1MessageDetailDto extends V1MessageSummaryDto {
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  cc: MailAddress[];
  bcc: MailAddress[];
  replyTo: string | null;
  decisionSource: DecisionSource;
  decisionReason: string;
  auth: AuthResult;
  trace: ClassifierTrace | null;
  senderRuleId: string | null;
}

export function toV1SummaryDto(r: MessageRecord, now: Date): V1MessageSummaryDto {
  return {
    id: r.id,
    syncSeq: r.syncSeq ?? 0,
    threadId: r.threadId || r.id,
    direction: r.direction ?? "inbound",
    receivedAt: r.receivedAt,
    updatedAt: r.updatedAt || r.receivedAt,
    fromAddress: r.fromAddress,
    fromName: r.fromName,
    toAddress: r.toAddress,
    subject: r.subject,
    snippet: r.snippet ?? null,
    summary: r.summary,
    keyInfo: r.keyInfo,
    category: r.category,
    importance: r.importance,
    confidence: r.confidence,
    action: r.action,
    path: pathOf(r),
    escalated: Boolean(r.classifierTrace?.escalation),
    dmarc: r.auth.dmarc,
    hasRaw: r.rawKey !== null,
    hasAttachments: Boolean(r.hasAttachments),
    isRead: Boolean(r.isRead),
    isStarred: Boolean(r.isStarred),
    followUp: followUpStatus(r),
    archivedAt: r.archivedAt ?? null,
    snoozedUntil: activeSnooze(r, now.getTime()),
  };
}

export function toV1DetailDto(r: MessageRecord, now: Date): V1MessageDetailDto {
  return {
    ...toV1SummaryDto(r, now),
    messageId: r.messageId,
    inReplyTo: r.inReplyTo ?? null,
    references: r.references ?? [],
    cc: r.cc ?? [],
    bcc: r.bcc ?? [],
    replyTo: r.replyTo ?? null,
    decisionSource: r.decisionSource,
    decisionReason: r.decisionReason,
    auth: r.auth,
    trace: r.classifierTrace,
    senderRuleId: r.senderRuleId,
  };
}
