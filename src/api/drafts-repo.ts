import type { DraftAttachment, DraftRecord, MailAddress } from "../domain/types";

export interface CreateDraftInput {
  id?: string | undefined;
  threadId?: string | null;
  replyToMessageId?: string | null;
  forwardOfMessageId?: string | null;
  fromAddress?: string | null;
  fromName?: string | null;
  to?: MailAddress[];
  cc?: MailAddress[];
  bcc?: MailAddress[];
  subject?: string;
  textBody?: string;
  htmlBody?: string | null;
  attachments?: DraftAttachment[];
}

export interface UpdateDraftInput {
  fromAddress?: string | null;
  fromName?: string | null;
  to?: MailAddress[];
  cc?: MailAddress[];
  bcc?: MailAddress[];
  subject?: string;
  textBody?: string;
  htmlBody?: string | null;
  attachments?: DraftAttachment[];
}

export interface DraftsRepository {
  list(): Promise<DraftRecord[]>;
  get(id: string): Promise<DraftRecord | null>;
  create(input: CreateDraftInput, now: Date): Promise<DraftRecord>;
  update(id: string, input: UpdateDraftInput, now: Date): Promise<DraftRecord | null>;
  delete(id: string): Promise<boolean>;
  deleteIfUnchanged(draft: DraftRecord): Promise<boolean>;
}

interface DraftRow {
  id: string;
  thread_id: string | null;
  reply_to_message_id: string | null;
  forward_of_message_id: string | null;
  from_address: string | null;
  from_name: string | null;
  to_json: string;
  cc_json: string;
  bcc_json: string;
  subject: string;
  text_body: string;
  html_body: string | null;
  attachments_json: string;
  created_at: string;
  updated_at: string;
}

export class D1DraftsRepository implements DraftsRepository {
  constructor(
    private readonly db: D1Database,
    private readonly newId: () => string = () => crypto.randomUUID(),
  ) {}

  async list(): Promise<DraftRecord[]> {
    const { results } = await this.db
      .prepare("SELECT * FROM drafts ORDER BY updated_at DESC")
      .all<DraftRow>();
    return results.map(toDraft);
  }

  async get(id: string): Promise<DraftRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM drafts WHERE id = ?")
      .bind(id)
      .first<DraftRow>();
    return row ? toDraft(row) : null;
  }

  async create(input: CreateDraftInput, now: Date): Promise<DraftRecord> {
    const id = input.id ?? this.newId();
    const iso = now.toISOString();
    const record: DraftRecord = {
      id,
      threadId: input.threadId ?? null,
      replyToMessageId: input.replyToMessageId ?? null,
      forwardOfMessageId: input.forwardOfMessageId ?? null,
      fromAddress: input.fromAddress ?? null,
      fromName: input.fromName ?? null,
      to: input.to ?? [],
      cc: input.cc ?? [],
      bcc: input.bcc ?? [],
      subject: input.subject ?? "",
      textBody: input.textBody ?? "",
      htmlBody: input.htmlBody ?? null,
      attachments: input.attachments ?? [],
      createdAt: iso,
      updatedAt: iso,
    };

    await this.db
      .prepare(
        `INSERT INTO drafts (
          id, thread_id, reply_to_message_id, forward_of_message_id,
          from_address, from_name, to_json, cc_json, bcc_json,
          subject, text_body, html_body, attachments_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        record.id,
        record.threadId,
        record.replyToMessageId,
        record.forwardOfMessageId,
        record.fromAddress,
        record.fromName,
        JSON.stringify(record.to),
        JSON.stringify(record.cc),
        JSON.stringify(record.bcc),
        record.subject,
        record.textBody,
        record.htmlBody,
        JSON.stringify(record.attachments),
        record.createdAt,
        record.updatedAt,
      )
      .run();

    return record;
  }

  async update(id: string, input: UpdateDraftInput, now: Date): Promise<DraftRecord | null> {
    const existing = await this.get(id);
    if (!existing) return null;

    const updated: DraftRecord = {
      ...existing,
      ...(input.fromAddress !== undefined ? { fromAddress: input.fromAddress } : {}),
      ...(input.fromName !== undefined ? { fromName: input.fromName } : {}),
      ...(input.to !== undefined ? { to: input.to } : {}),
      ...(input.cc !== undefined ? { cc: input.cc } : {}),
      ...(input.bcc !== undefined ? { bcc: input.bcc } : {}),
      ...(input.subject !== undefined ? { subject: input.subject } : {}),
      ...(input.textBody !== undefined ? { textBody: input.textBody } : {}),
      ...(input.htmlBody !== undefined ? { htmlBody: input.htmlBody } : {}),
      ...(input.attachments !== undefined ? { attachments: input.attachments } : {}),
      updatedAt: now.toISOString(),
    };

    const result = await this.db
      .prepare(
        `UPDATE drafts SET
          from_address = ?, from_name = ?, to_json = ?, cc_json = ?, bcc_json = ?,
          subject = ?, text_body = ?, html_body = ?, attachments_json = ?, updated_at = ?
         WHERE id = ?`,
      )
      .bind(
        updated.fromAddress,
        updated.fromName,
        JSON.stringify(updated.to),
        JSON.stringify(updated.cc),
        JSON.stringify(updated.bcc),
        updated.subject,
        updated.textBody,
        updated.htmlBody,
        JSON.stringify(updated.attachments),
        updated.updatedAt,
        id,
      )
      .run();

    return result.meta.changes ? updated : null;
  }

  async deleteIfUnchanged(draft: DraftRecord): Promise<boolean> {
    // 时间戳只有毫秒精度。用发信时的快照原子比对，忽略回调对 thread_id 的修正。
    const result = await this.db
      .prepare(
        `DELETE FROM drafts
         WHERE id = ? AND created_at = ? AND updated_at = ?
           AND reply_to_message_id IS ? AND forward_of_message_id IS ?
           AND from_address IS ? AND from_name IS ? AND to_json = ? AND cc_json = ? AND bcc_json = ?
           AND subject = ? AND text_body = ? AND html_body IS ? AND attachments_json = ?`,
      )
      .bind(
        draft.id,
        draft.createdAt,
        draft.updatedAt,
        draft.replyToMessageId,
        draft.forwardOfMessageId,
        draft.fromAddress,
        draft.fromName,
        JSON.stringify(draft.to),
        JSON.stringify(draft.cc),
        JSON.stringify(draft.bcc),
        draft.subject,
        draft.textBody,
        draft.htmlBody,
        JSON.stringify(draft.attachments),
      )
      .run();
    return result.meta.changes > 0;
  }

  async delete(id: string): Promise<boolean> {
    const res = await this.db.prepare("DELETE FROM drafts WHERE id = ?").bind(id).run();
    return (res.meta.changes ?? 0) > 0;
  }
}

function toDraft(row: DraftRow): DraftRecord {
  return {
    id: row.id,
    threadId: row.thread_id,
    replyToMessageId: row.reply_to_message_id,
    forwardOfMessageId: row.forward_of_message_id,
    fromAddress: row.from_address,
    fromName: row.from_name,
    to: parseJson<MailAddress[]>(row.to_json, []),
    cc: parseJson<MailAddress[]>(row.cc_json, []),
    bcc: parseJson<MailAddress[]>(row.bcc_json, []),
    subject: row.subject,
    textBody: row.text_body,
    htmlBody: row.html_body,
    attachments: parseJson<DraftAttachment[]>(row.attachments_json, []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
