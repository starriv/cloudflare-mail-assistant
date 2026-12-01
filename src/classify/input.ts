import type { AttachmentMeta, Signals } from "../domain/types";

export interface ClassifyInput {
  fromAddress: string;
  fromName: string | null;
  subject: string;
  date: string | null;
  body: string;
  attachments: AttachmentMeta[];
  signals: Signals;
  detectedOtp: string | null;
  referenceDate?: string;
  requestId?: string;
}

export function describeAttachments(input: ClassifyInput): string {
  if (!input.attachments.length) return "无";
  return input.attachments
    .slice(0, 10)
    .map((a) => `${a.filename} (${a.mimeType}, ${Math.ceil(a.size / 1024)} KB)`)
    .join("; ");
}
