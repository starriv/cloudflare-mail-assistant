import type { Action, MessageRecord } from "../domain/types";

export interface ListItemDto {
  id: string;
  receivedAt: string;
  fromAddress: string;
  fromName: string | null;
  toAddress: string;
  subject: string;
  category: MessageRecord["category"];
  importance: MessageRecord["importance"];
  confidence: number | null;
  action: Action;
  path: string;
  escalated: boolean;
  dmarc: MessageRecord["auth"]["dmarc"];
  digested: boolean;
  hasRaw: boolean;
}

export interface DetailDto extends ListItemDto {
  summary: string | null;
  keyInfo: MessageRecord["keyInfo"];
  decisionSource: MessageRecord["decisionSource"];
  decisionReason: string;
  auth: MessageRecord["auth"];
  trace: MessageRecord["classifierTrace"];
  digestedAt: string | null;
  senderRuleId: string | null;
}

export function pathOf(r: MessageRecord): string {
  return r.classifierTrace?.resolvedBy ?? r.decisionSource;
}

export function toListItemDto(r: MessageRecord): ListItemDto {
  return {
    id: r.id,
    receivedAt: r.receivedAt,
    fromAddress: r.fromAddress,
    fromName: r.fromName,
    toAddress: r.toAddress,
    subject: r.subject,
    category: r.category,
    importance: r.importance,
    confidence: r.confidence,
    action: r.action === "sent" ? "forward" : r.action,
    path: pathOf(r),
    escalated: Boolean(r.classifierTrace?.escalation),
    dmarc: r.auth.dmarc,
    digested: r.digestedAt !== null,
    hasRaw: r.rawKey !== null,
  };
}

export function toDetailDto(r: MessageRecord): DetailDto {
  return {
    ...toListItemDto(r),
    summary: r.summary,
    keyInfo: r.keyInfo,
    decisionSource: r.decisionSource,
    decisionReason: r.decisionReason,
    auth: r.auth,
    trace: r.classifierTrace,
    digestedAt: r.digestedAt,
    senderRuleId: r.senderRuleId,
  };
}
