import type { AttachmentMeta, ExtractedAttachment, Signals } from "../domain/types";
import { normalizeBody, normalizeMarkdown, truncate } from "../lib/text";
import {
  type ClassifyClairicStateVars,
  renderAttachment,
  renderAttachments,
  renderDocuments,
  renderMailContent,
  renderSender,
} from "../prompts";
import { neutralizePromptText, promptLine } from "../prompts/sanitize";
import { cleanVerificationCode } from "./sanitize";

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

export function classifyPromptVars(
  input: ClassifyInput,
  maxBodyChars: number,
): ClassifyClairicStateVars {
  const s = input.signals;
  const otp = cleanVerificationCode(input.detectedOtp);
  return {
    spf: s.auth.spf,
    dkim: s.auth.dkim,
    dmarc: s.auth.dmarc,
    bulk: s.bulk,
    allowlistSpoofSuspected: Boolean(s.allowlistSpoofSuspected),
    hasDetectedOtp: Boolean(otp),
    detectedOtp: otp ?? "",
    sender: renderSender(input.fromName, input.fromAddress),
    subject: promptLine(input.subject || "(无主题)", 320),
    date: promptLine(input.date ?? "未知", 80),
    attachments: renderAttachments(
      input.attachments.slice(0, 10).map((a, i) => ({
        filename: promptLine(a.filename, 120),
        mimeType: promptLine(a.mimeType, 80),
        sizeKb: Math.ceil(a.size / 1024),
        separator: i > 0,
      })),
    ),
    content: composeMailContent(input, maxBodyChars),
  };
}

/** 正文超长时至少保留这么多预算给正文；附件文本是发件人可控的，不能挤掉正文。 */
const BODY_MIN_SHARE = 0.75;

const safeFilename = (s: string): string => promptLine(s, 120).replace(/[[\]]/g, "") || "(未命名)";

export function composeMailContent(input: ClassifyInput, maxBodyChars: number): string {
  const body = neutralizePromptText(normalizeBody(input.body));
  const docs = (input.extractedAttachments ?? [])
    .map((d) => ({
      filename: safeFilename(d.filename),
      text: neutralizePromptText(normalizeMarkdown(d.text)),
    }))
    .filter((d) => d.text.length > 0);

  if (!docs.length) {
    return renderMailContent(truncate(body, maxBodyChars), "");
  }

  const blocks = docs.map(renderAttachment);
  const fullDocSection = renderDocuments(blocks);
  if (!body) {
    return formatDocBlocks(blocks, maxBodyChars);
  }

  const bodyLen = Array.from(body).length;
  const docLen = Array.from(fullDocSection).length;
  if (bodyLen + 2 + docLen <= maxBodyChars) {
    return renderMailContent(body, fullDocSection);
  }

  const minDocBudget = Math.max(1, Math.floor(maxBodyChars * (1 - BODY_MIN_SHARE)));
  const docBudget = Math.min(docLen, Math.max(minDocBudget, maxBodyChars - bodyLen - 2));
  const bodyBudget = Math.max(1, maxBodyChars - docBudget - 2);
  return truncate(
    renderMailContent(truncate(body, bodyBudget), formatDocBlocks(blocks, docBudget)),
    maxBodyChars,
  );
}

function formatDocBlocks(blocks: string[], budget: number): string {
  const joined = renderDocuments(blocks);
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
  return truncate(renderDocuments(blocks.map((b, i) => truncate(b, alloc[i] ?? 1))), budget);
}
