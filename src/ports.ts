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
  to: MailAddress;
  subject: string;
  text: string;
  html: string;
  replyTo?: MailAddress;
  headers?: Record<string, string>;
  attachments?: OutgoingAttachment[];
}

export interface Mailer {
  send(mail: OutgoingMail): Promise<void>;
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

export interface MessageStore {
  save(record: MessageRecord): Promise<void>;
  listUndigested(limit: number): Promise<MessageRecord[]>;
  markDigested(ids: string[], at: Date): Promise<void>;
  purgeBefore(cutoff: Date): Promise<number>;
}

export interface RawArchive {
  put(key: string, raw: Uint8Array, meta: Record<string, string>): Promise<void>;
}
