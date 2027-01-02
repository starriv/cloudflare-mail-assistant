import type { ApiScope } from "../domain/types";
import type { V1MessageDetailDto, V1MessageSummaryDto } from "./dto";

export { FOLLOW_UP_STATUSES, type FollowUpStatus } from "../domain/types";
export type {
  GlanceConfigDto,
  GlanceImportantItem,
  GlanceLowPriorityGroup,
  GlanceNormalItem,
  GlanceRefreshRequest,
  GlanceReport,
  GlanceResponse,
  GlanceSourcePreview,
  GlanceStateDto,
  GlanceStatus,
  GlanceSummary,
  GlanceTodoDto,
  GlanceTodoPriority,
  GlanceTodoRecord,
  GlanceTodoStatus,
  GlanceUrgency,
  PatchGlanceTodoRequest,
  PatchGlanceTodoResponse,
} from "../glance/types";
export type { V1MessageDetailDto, V1MessageSummaryDto };

export const MAIL_SEARCH_LIMIT = 100;
export const MAIL_BATCH_LIMIT = 100;
export const DRAFT_RECIPIENTS_CHANGED = "DRAFT_RECIPIENTS_CHANGED";

export const MAILBOX_VIEWS = [
  "focus",
  "inbox",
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
  "inbox",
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
  "follow_up",
  "reopen_follow_up",
  "complete_follow_up",
  "clear_follow_up",
  "delete",
] as const;
export type BatchOp = (typeof BATCH_OPS)[number];

export interface MailboxCounts {
  /** Server time used for the snooze cutoff. Older responses may omit it. */
  generatedAt?: string;
  focusUnread: number;
  inboxUnread: number;
  quarantineUnread: number;
  snoozedCount: number;
  nextSnoozedUntil: string | null;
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
