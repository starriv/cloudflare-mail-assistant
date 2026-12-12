import type { DraftAttachment } from "../domain/types";

export interface UploadedAttachmentRecord extends DraftAttachment {
  r2Key: string;
  createdAt: string;
}

export interface AttachmentsRepository {
  create(record: UploadedAttachmentRecord): Promise<void>;
  getMany(ids: readonly string[]): Promise<UploadedAttachmentRecord[]>;
  deleteMany(ids: readonly string[]): Promise<string[]>;
}

interface AttachmentRow {
  id: string;
  filename: string;
  mime_type: string;
  size: number;
  r2_key: string;
  created_at: string;
}

export class D1AttachmentsRepository implements AttachmentsRepository {
  constructor(private readonly db: D1Database) {}

  async create(r: UploadedAttachmentRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO uploaded_attachments (id, filename, mime_type, size, r2_key, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(r.id, r.filename, r.mimeType, r.size, r.r2Key, r.createdAt)
      .run();
  }

  async getMany(ids: readonly string[]): Promise<UploadedAttachmentRecord[]> {
    const unique = [...new Set(ids)];
    if (!unique.length) return [];
    const placeholders = unique.map(() => "?").join(",");
    const { results } = await this.db
      .prepare(`SELECT * FROM uploaded_attachments WHERE id IN (${placeholders})`)
      .bind(...unique)
      .all<AttachmentRow>();

    const byId = new Map(
      results.map((row) => [
        row.id,
        {
          id: row.id,
          filename: row.filename,
          mimeType: row.mime_type,
          size: row.size,
          r2Key: row.r2_key,
          createdAt: row.created_at,
        },
      ]),
    );
    const ordered: UploadedAttachmentRecord[] = [];
    for (const id of unique) {
      const found = byId.get(id);
      if (found) ordered.push(found);
    }
    return ordered;
  }

  async deleteMany(ids: readonly string[]): Promise<string[]> {
    const unique = [...new Set(ids)];
    if (!unique.length) return [];
    const placeholders = unique.map(() => "?").join(",");
    // 同一上传文件可供多份草稿使用。检查引用、获取键和删除记录在同一事务中完成。
    const removable = `id IN (${placeholders}) AND NOT EXISTS (
      SELECT 1 FROM drafts d, json_each(d.attachments_json) j
      WHERE json_extract(j.value, '$.id') = uploaded_attachments.id
    )`;
    const [found] = await this.db.batch([
      this.db.prepare(`SELECT r2_key FROM uploaded_attachments WHERE ${removable}`).bind(...unique),
      this.db.prepare(`DELETE FROM uploaded_attachments WHERE ${removable}`).bind(...unique),
    ]);
    return ((found?.results ?? []) as { r2_key: string }[]).map((r) => r.r2_key);
  }
}

export function toPublicAttachment(r: UploadedAttachmentRecord): DraftAttachment {
  return {
    id: r.id,
    filename: r.filename,
    mimeType: r.mimeType,
    size: r.size,
  };
}
