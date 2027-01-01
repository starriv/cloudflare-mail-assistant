import type { ClassifyInput } from "./classify/input";
import type {
  Classification,
  ExtractedAttachment,
  MailAddress,
  MessageRecord,
  ParsedAttachment,
} from "./domain/types";

export interface InboundEmail {
  readonly envelopeFrom: string;
  readonly envelopeTo: string;
  readonly rawSize: number;
  readRaw(): Promise<Uint8Array>;
  forward(to: string, headers?: Record<string, string>): Promise<void>;
}

export interface OutgoingAttachment {
  filename: string;
  contentType: string;
  content: Uint8Array;
}

export interface OutgoingMail {
  idempotencyKey?: string;
  from: MailAddress;
  to: MailAddress | MailAddress[];
  cc?: MailAddress[];
  bcc?: MailAddress[];
  subject: string;
  text: string;
  html?: string;
  replyTo?: MailAddress;
  headers?: Record<string, string>;
  attachments?: OutgoingAttachment[];
}

export interface MailSendResult {
  resendEmailId?: string;
  messageId?: string;
}

export interface Mailer {
  send(mail: OutgoingMail): Promise<MailSendResult>;
  /** 仅支持上游幂等重试的通道实现，绑定账号和实际发送内容。 */
  retryBinding?(mail: OutgoingMail): Promise<string>;
}

/** 上游明确拒绝，确定本次请求没有投递。 */
export class MailRejected extends Error {}

export interface Classifier {
  readonly name: string;
  classify(input: ClassifyInput): Promise<Classification>;
}

export interface DocumentExtractor {
  extract(
    attachments: readonly ParsedAttachment[],
    requestId?: string,
  ): Promise<ExtractedAttachment[]>;
}

export const RAW_DELETE_LIMIT = 1000;

export interface PurgeResult {
  purged: number;
  rawKeys: string[];
}

export interface MessageStore {
  save(
    record: MessageRecord,
    resendEmailId?: string,
    parentId?: string,
  ): Promise<Pick<MessageRecord, "threadId" | "messageId" | "updatedAt" | "syncSeq">>;
  /** 清理过期数据，返回第一批需要从 R2 删除的原文与附件键。 */
  purgeBefore(cutoff: Date, now?: Date): Promise<PurgeResult>;
  pendingRawDeletes?(after: string): Promise<string[]>;
  ackRawDeletes?(keys: readonly string[]): Promise<void>;
  findThreadId?(messageIds: readonly string[]): Promise<string | null>;
  purgeExpiredAux?(now: Date): Promise<void>;
}

export interface RawArchive {
  put(key: string, raw: Uint8Array, meta: Record<string, string>): Promise<void>;
}
