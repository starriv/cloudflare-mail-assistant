import { type GatewaySettings, runOptions, withTimeout } from "../classify/runtime";
import type { ExtractedAttachment, ParsedAttachment } from "../domain/types";
import type { Logger } from "../lib/logger";
import { normalizeMarkdown } from "../lib/text";
import {
  ensureDocumentFilename,
  MAX_DOC_ATTACHMENTS,
  MAX_DOC_BYTES,
  MAX_TOTAL_DOC_BYTES,
  resolveDocumentMime,
} from "../mail/attachments";
import type { DocumentExtractor } from "../ports";

export interface MarkdownBinding {
  toMarkdown(
    files: MarkdownDocument[],
    options?: ConversionRequestOptions,
  ): Promise<ConversionResponse[]>;
}

export interface DocumentExtractorOptions {
  gateway?: GatewaySettings | null;
  timeoutMs?: number;
  logger?: Logger;
}

export class WorkersAiDocumentExtractor implements DocumentExtractor {
  constructor(
    private readonly ai: MarkdownBinding,
    private readonly opts: DocumentExtractorOptions = {},
  ) {}

  async extract(
    attachments: readonly ParsedAttachment[],
    requestId?: string,
  ): Promise<ExtractedAttachment[]> {
    const selected = selectCandidates(attachments);
    if (!selected.length) return [];

    const docs: MarkdownDocument[] = selected.map((c) => ({
      name: ensureDocumentFilename(c.filename, c.mimeType),
      blob: new Blob([c.content as Uint8Array<ArrayBuffer>], { type: c.mimeType }),
    }));

    const [gw] = runOptions(this.opts.gateway, requestId);
    const options: ConversionRequestOptions = {
      ...(gw?.gateway ? { gateway: gw.gateway } : {}),
      conversionOptions: {
        pdf: { metadata: false, images: { convert: false } },
        docx: { images: { convert: false } },
      },
    };

    const responses = await withTimeout(
      this.ai.toMarkdown(docs, options),
      this.opts.timeoutMs ?? 10_000,
    );

    const out: ExtractedAttachment[] = [];
    for (let i = 0; i < responses.length; i++) {
      const res = responses[i];
      const src = selected[i];
      if (!res || !src) continue;
      if (res.format === "error") {
        this.opts.logger?.warn("attachment_convert_error", {
          filename: src.filename,
          mimeType: src.mimeType,
          error: res.error,
        });
        continue;
      }
      const text = normalizeMarkdown(res.data);
      if (text) {
        out.push({ filename: src.filename, mimeType: src.mimeType, text });
      }
    }
    return out;
  }
}

interface Candidate {
  filename: string;
  mimeType: string;
  content: Uint8Array;
}

function selectCandidates(attachments: readonly ParsedAttachment[]): Candidate[] {
  const out: Candidate[] = [];
  let totalBytes = 0;
  for (const a of attachments) {
    if (out.length >= MAX_DOC_ATTACHMENTS) break;
    if (!a.content || a.content.byteLength === 0 || a.content.byteLength > MAX_DOC_BYTES) continue;
    const mimeType = resolveDocumentMime(a.filename, a.mimeType);
    if (!mimeType) continue;
    if (totalBytes + a.content.byteLength > MAX_TOTAL_DOC_BYTES) continue;
    totalBytes += a.content.byteLength;
    out.push({ filename: a.filename, mimeType, content: a.content });
  }
  return out;
}
