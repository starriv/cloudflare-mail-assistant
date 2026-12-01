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
  from: MailAddress | null;
  replyTo?: MailAddress | null;
  returnPath?: string | null;
  to: MailAddress[];
  subject: string;
  date: string | null;
  text: string;
  otp: string | null;
  headers: MailHeader[];
  attachments: ParsedAttachment[];
}

export interface MatchedRule {
  id: string;
  action: "trust" | "digest" | "quarantine";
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

export const ACTIONS = ["forward", "digest", "quarantine"] as const;
export type Action = (typeof ACTIONS)[number];

export type DecisionSource = "rule" | "ai" | "fallback";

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
  action: Action;
  decisionSource: DecisionSource;
  decisionReason: string;
  auth: AuthResult;
  classifierTrace: ClassifierTrace | null;
  rawKey: string | null;
  digestedAt: string | null;
  senderRuleId: string | null;
}
