import type { RawArchive } from "../ports";
import { ackRawDeletes } from "./raw-deletes";

export class R2RawArchive implements RawArchive {
  constructor(private readonly bucket: R2Bucket) {}

  async put(key: string, raw: Uint8Array, meta: Record<string, string>): Promise<void> {
    await this.bucket.put(key, raw, {
      httpMetadata: { contentType: "message/rfc822" },
      customMetadata: meta,
    });
  }
}

export class R2RawReader {
  constructor(
    private readonly bucket: R2Bucket,
    private readonly db?: D1Database,
  ) {}

  async get(key: string): Promise<ReadableStream | null> {
    const obj = await this.bucket.get(key);
    return obj ? obj.body : null;
  }

  async getWithMeta(
    key: string,
  ): Promise<{ body: ReadableStream; meta: Record<string, string> } | null> {
    const obj = await this.bucket.get(key);
    return obj ? { body: obj.body, meta: obj.customMetadata ?? {} } : null;
  }

  async delete(keys: string[]): Promise<void> {
    if (!keys.length) return;
    await this.bucket.delete(keys);
    if (this.db) await ackRawDeletes(this.db, keys);
  }
}
