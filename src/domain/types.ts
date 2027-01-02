export const CATEGORIES = [
  "verification",
  "action_required",
  "personal",
  "transaction",
  "notification",
  "newsletter",
  "promotion",
  "spam",
  "phishing",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const IMPORTANCE = ["high", "normal", "low"] as const;
export type Importance = (typeof IMPORTANCE)[number];

export type AuthStatus = "pass" | "fail" | "softfail" | "neutral" | "none" | "error" | "unknown";

export interface AuthResult {
  spf: AuthStatus;
  dkim: AuthStatus;
  dmarc: AuthStatus;
  authservId: string | null;
}

export interface MailAddress {
  address: string;
  name?: string;
}

export interface MailHeader {
  key: string;
  value: string;
}

export interface AttachmentMeta {
  filename: string;
  mimeType: string;
  size: number;
}

export interface ParsedAttachment extends AttachmentMeta {
  content?: Uint8Array;
}

export interface ExtractedAttachment {
  filename: string;
  mimeType: string;
  text: string;
}

export interface ParsedMail {
  messageId: string | null;
  inReplyTo?: string | null;
  references?: string[];
  from: MailAddress | null;
  replyTo?: MailAddress | null;
  returnPath?: string | null;
  to: MailAddress[];
  cc?: MailAddress[];
  subject: string;
  date: string | null;
  text: string;
  html?: string | null;
  otp: string | null;
  headers: MailHeader[];
  attachments: ParsedAttachment[];
}

export interface MatchedRule {
  id: string;
  action: "trust" | "inbox" | "quarantine";
  label: string;
}

export interface Signals {
  auth: AuthResult;
  senderAddress: string;
  senderDomain: string;
  allowlisted: boolean;
  allowlistSpoofSuspected: boolean;
  blocklisted: boolean;
  senderRule: MatchedRule | null;
  bulk: boolean;
}

export interface KeyInfo {
  verificationCode?: string;
  amount?: string;
  deadline?: string;
  trackingNumber?: string;
}

export interface Classification {
  category: Category;
  importance: Importance;
  confidence: number;
  summary: string;
  keyPoints: string[];
  keyInfo: KeyInfo;
  reason: string;
  needsFollowUp?: boolean;
  trace?: ClassifierTrace;
}

export interface ClassifierStep {
  classifier: string;
  ok: boolean;
  category?: Category;
  confidence?: number;
  error?: string;
}

export interface ClassifierTrace {
  resolvedBy: string;
  escalation: string | null;
  steps: ClassifierStep[];
}

export const ACTIONS = ["forward", "inbox", "quarantine"] as const;
export type Action = (typeof ACTIONS)[number];
export type StoredAction = Action | "sent";

export const FOLLOW_UP_STATUSES = ["none", "pending", "done"] as const;
export type FollowUpStatus = (typeof FOLLOW_UP_STATUSES)[number];

export type DecisionSource = "rule" | "ai" | "fallback" | "user";

export const DIRECTIONS = ["inbound", "outbound"] as const;
export type MessageDirection = (typeof DIRECTIONS)[number];

export interface Decision {
  action: Action;
  source: DecisionSource;
  reason: string;
}

export interface MessageRecord {
  id: string;
  receivedAt: string;
  messageId: string | null;
  fromAddress: string;
  fromName: string | null;
  toAddress: string;
  subject: string;
  category: Category | null;
  importance: Importance | null;
  confidence: number | null;
  summary: string | null;
  keyInfo: KeyInfo;
  action: StoredAction;
  decisionSource: DecisionSource;
  decisionReason: string;
  auth: AuthResult;
  classifierTrace: ClassifierTrace | null;
  rawKey: string | null;
  senderRuleId: string | null;
  direction?: MessageDirection;
  threadId?: string;
  inReplyTo?: string | null;
  references?: string[];
  cc?: MailAddress[];
  bcc?: MailAddress[];
  replyTo?: string | null;
  snippet?: string | null;
  hasAttachments?: boolean;
  isRead?: boolean;
  isStarred?: boolean;
  followUp?: FollowUpStatus;
  archivedAt?: string | null;
  snoozedUntil?: string | null;
  updatedAt?: string;
  deletedAt?: string | null;
  syncSeq?: number;
}

export const API_SCOPES = [
  "mail:read",
  "mail:write",
  "mail:send",
  "policy:read",
  "policy:write",
  "admin",
] as const;
export type ApiScope = (typeof API_SCOPES)[number];

export interface DraftAttachment {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
}

export interface DraftRecord {
  id: string;
  threadId: string | null;
  replyToMessageId: string | null;
  forwardOfMessageId: string | null;
  fromAddress: string | null;
  fromName: string | null;
  to: MailAddress[];
  cc: MailAddress[];
  bcc: MailAddress[];
  subject: string;
  textBody: string;
  htmlBody: string | null;
  attachments: DraftAttachment[];
  createdAt: string;
  updatedAt: string;
}

export const DEVICE_PLATFORMS = ["ios", "macos", "android", "web", "webhook"] as const;
export type DevicePlatform = (typeof DEVICE_PLATFORMS)[number];

export interface DeviceRecord {
  id: string;
  platform: DevicePlatform;
  token: string;
  label: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}
