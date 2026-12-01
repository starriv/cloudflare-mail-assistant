import type { AttachmentMeta, ExtractedAttachment, Signals } from "../domain/types";
import { normalizeBody, normalizeMarkdown, singleLine, truncate } from "../lib/text";

export interface ClassifyInput {
  fromAddress: string;
  fromName: string | null;
  subject: string;
  date: string | null;
  body: string;
  attachments: AttachmentMeta[];
  extractedAttachments?: ExtractedAttachment[];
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

/** 正文超长时至少保留这么多预算给正文；附件文本是发件人可控的，不能挤掉正文。 */
const BODY_MIN_SHARE = 0.75;

const ATTACHMENT_MARKER = /\[\s*附件内容\s*[：:]/g;

/** 正文和附件文本里伪造的「[附件内容：…]」标记改写掉，只有我们自己拼的分节标记能被模型当成附件边界。 */
const neutralizeAttachmentMarker = (s: string): string =>
  s.replace(ATTACHMENT_MARKER, "(附件内容：");

const safeFilename = (s: string): string => singleLine(s).replace(/[[\]]/g, "") || "(未命名)";

export function composeMailContent(input: ClassifyInput, maxBodyChars: number): string {
  const body = neutralizeAttachmentMarker(normalizeBody(input.body));
  const docs = (input.extractedAttachments ?? [])
    .map((d) => ({
      filename: safeFilename(d.filename),
      text: neutralizeAttachmentMarker(normalizeMarkdown(d.text)),
    }))
    .filter((d) => d.text.length > 0);

  if (!docs.length) {
    return truncate(body, maxBodyChars) || "(正文为空)";
  }

  const blocks = docs.map((d) => `[附件内容：${d.filename}]\n${d.text}`);
  const fullDocSection = blocks.join("\n\n");
  if (!body) {
    return formatDocBlocks(blocks, maxBodyChars);
  }

  const bodyLen = Array.from(body).length;
  const docLen = Array.from(fullDocSection).length;
  if (bodyLen + 2 + docLen <= maxBodyChars) {
    return `${body}\n\n${fullDocSection}`;
  }

  const minDocBudget = Math.max(1, Math.floor(maxBodyChars * (1 - BODY_MIN_SHARE)));
  const docBudget = Math.min(docLen, Math.max(minDocBudget, maxBodyChars - bodyLen - 2));
  const bodyBudget = Math.max(1, maxBodyChars - docBudget - 2);
  return `${truncate(body, bodyBudget)}\n\n${formatDocBlocks(blocks, docBudget)}`;
}

function formatDocBlocks(blocks: string[], budget: number): string {
  const joined = blocks.join("\n\n");
  if (blocks.length <= 1 || Array.from(joined).length <= budget) {
    return truncate(joined, budget);
  }

  const sepChars = (blocks.length - 1) * 2;
  const avail = Math.max(blocks.length, budget - sepChars);
  const lengths = blocks.map((b) => Array.from(b).length);
  const order = lengths.map((_, i) => i).sort((a, b) => (lengths[a] ?? 0) - (lengths[b] ?? 0));
  const alloc = new Array<number>(blocks.length).fill(0);
  let remaining = avail;
  for (let k = 0; k < order.length; k++) {
    const idx = order[k] as number;
    const share = Math.max(1, Math.floor(remaining / (order.length - k)));
    const used = Math.min(lengths[idx] ?? 0, share);
    alloc[idx] = used;
    remaining = Math.max(0, remaining - used);
  }
  return blocks.map((b, i) => truncate(b, alloc[i] ?? 1)).join("\n\n");
}
