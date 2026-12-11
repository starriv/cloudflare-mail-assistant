import type { ApiScope } from "../domain/types";
import type { V1MessageDetailDto, V1MessageSummaryDto } from "./dto";

export type { V1MessageDetailDto, V1MessageSummaryDto };

export const MAILBOX_VIEWS = [
  "focus",
  "digest",
  "quarantine",
  "snoozed",
  "sent",
  "starred",
  "archived",
  "all",
] as const;
export type MailboxView = (typeof MAILBOX_VIEWS)[number];

export const INBOUND_MAILBOX_VIEWS = [
  "focus",
  "digest",
  "snoozed",
  "starred",
  "archived",
  "quarantine",
  "all",
] as const;
export type InboundMailboxView = (typeof INBOUND_MAILBOX_VIEWS)[number];

export const OUTBOUND_MAILBOX_VIEWS = ["sent", "starred", "archived", "all"] as const;
export type OutboundMailboxView = (typeof OUTBOUND_MAILBOX_VIEWS)[number];

export const KEY_INFO_FIELDS = [
  "verificationCode",
  "amount",
  "deadline",
  "trackingNumber",
] as const;
export type KeyInfoField = (typeof KEY_INFO_FIELDS)[number];

export const BATCH_OPS = [
  "mark_read",
  "mark_unread",
  "star",
  "unstar",
  "archive",
  "unarchive",
  "delete",
] as const;
export type BatchOp = (typeof BATCH_OPS)[number];

export interface MailboxCounts {
  focusUnread: number;
  digestPending: number;
  quarantineUnread: number;
  snoozedCount: number;
  totalUnread: number;
}

export interface ApiTokenMeta {
  id: string;
  name: string;
  tokenPrefix: string;
  scopes: ApiScope[];
  devicePublicKey: string | null;
  createdBy: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
}

export type RemoteImagesMode = "auto" | "show" | "block";
export type RemoteImagesDecisionSource = "ai" | "rule" | "manual" | "fallback" | "default";

export interface RemoteImagesDecision {
  decision: "show" | "block";
  source: RemoteImagesDecisionSource;
  confidence?: number;
}

export interface CreatedApiToken extends ApiTokenMeta {
  token: string;
}
