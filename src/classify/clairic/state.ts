import { normalizeBody, truncate } from "../../lib/text";
import { type ClassifyInput, describeAttachments } from "../input";

const SIGNAL_HEADER = "【系统检测】";
const MAIL_HEADER = "【邮件】";

const neutralizeSectionMarkers = (s: string): string =>
  s.replaceAll(SIGNAL_HEADER, "[系统 检测]").replaceAll(MAIL_HEADER, "[邮 件]");

export function buildState(input: ClassifyInput, maxBodyChars: number): string {
  const s = input.signals;
  const body = truncate(normalizeBody(input.body), maxBodyChars);
  const mailBlock = [
    `发件人：${input.fromName ? `${input.fromName} ` : ""}<${input.fromAddress}>`,
    `主题：${input.subject || "(无主题)"}`,
    `日期：${input.date ?? "未知"}`,
    `附件：${describeAttachments(input)}`,
    "",
    body || "(正文为空)",
  ]
    .map(neutralizeSectionMarkers)
    .join("\n");

  return [
    SIGNAL_HEADER,
    `SPF ${s.auth.spf}；DKIM ${s.auth.dkim}；DMARC ${s.auth.dmarc}；群发邮件：${s.bulk ? "是" : "否"}`,
    s.allowlistSpoofSuspected ? "警告：发件地址被用户设为信任，但 DMARC 未通过，可能是伪造" : null,
    input.detectedOtp ? `解析器识别到验证码：${input.detectedOtp}` : null,
    "",
    MAIL_HEADER,
    mailBlock,
  ]
    .filter((l) => l !== null)
    .join("\n");
}
