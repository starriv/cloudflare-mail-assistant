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
  messageId?: string;
}

export interface Mailer {
  send(mail: OutgoingMail): Promise<MailSendResult>;
}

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
  save(record: MessageRecord): Promise<void>;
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
