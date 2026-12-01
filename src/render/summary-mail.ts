import type { Config } from "../config";
import type { Classification, ParsedMail, Signals } from "../domain/types";
import { formatAddress } from "../lib/address";
import { escapeHtml } from "../lib/text";
import { toSummaryNotice } from "../notify/notice";
import type { OutgoingMail } from "../ports";
import { formatDateTime, formatPercent } from "./format";
import {
  authLabel,
  authTone,
  CATEGORY_LABEL,
  CATEGORY_TONE,
  IMPORTANCE_LABEL,
  IMPORTANCE_TONE,
  resolvedByLabel,
} from "./labels";
import {
  bulletList,
  card,
  chip,
  codePanel,
  detailRows,
  emailDocument,
  type Fact,
  factTiles,
  notice,
  rule,
  sectionLabel,
  senderRow,
  status,
  text,
} from "./ui/components";

export interface SummaryMailInput {
  mail: ParsedMail;
  classification: Classification;
  signals: Signals;
  envelopeTo: string;
  receivedAt: Date;
  attachRaw?: Uint8Array;
  config: Pick<Config, "sender" | "destination" | "timezone">;
}

const KEY_INFO_ROWS = [
  ["verificationCode", "验证码"],
  ["amount", "金额"],
  ["deadline", "截止"],
  ["trackingNumber", "单号"],
] as const;

export function renderSummaryMail(input: SummaryMailInput): OutgoingMail {
  const { mail, classification: c, signals, config } = input;
  const notice = toSummaryNotice({
    mail,
    classification: c,
    signals,
    envelopeTo: input.envelopeTo,
    receivedAt: input.receivedAt,
    timeZone: config.timezone,
  });
  const code = notice.code ?? undefined;
  const keyInfo = { ...c.keyInfo, ...(code ? { verificationCode: code } : {}) };
  const originalSubject = notice.subject;
  const subject = notice.title;

  const sender = formatAddress(mail.from);
  const when = formatDateTime(input.receivedAt, config.timezone);
  const dmarcWarn = signals.auth.dmarc !== "pass";
  const authLine = `SPF ${authLabel(signals.auth.spf)}，DKIM ${authLabel(signals.auth.dkim)}，DMARC ${authLabel(signals.auth.dmarc)}`;
  const kvRows = KEY_INFO_ROWS.flatMap(([k, label]) => {
    const v = keyInfo[k];
    return v ? [[label, v] as const] : [];
  });

  const text = [
    c.summary,
    "",
    ...(c.keyPoints.length ? ["要点", ...c.keyPoints.map((p) => `- ${p}`), ""] : []),
    ...(kvRows.length ? ["关键信息", ...kvRows.map(([k, v]) => `${k}：${v}`), ""] : []),
    `发件人：${sender}`,
    `原主题：${originalSubject}`,
    `收件地址：${input.envelopeTo}`,
    `收到时间：${when}`,
    `分类：${CATEGORY_LABEL[c.category]}，重要度${IMPORTANCE_LABEL[c.importance]}，把握 ${formatPercent(c.confidence)}`,
    `鉴权：${authLine}${dmarcWarn ? "（发件域名未通过 DMARC，留意冒充）" : ""}`,
    "",
    input.attachRaw ? "原邮件见附件 original.eml。直接回复本邮件会发给原发件人。" : "",
  ].join("\n");

  const html = renderSummaryHtml({
    subject,
    originalSubject,
    c,
    code,
    signals,
    mail,
    when,
    envelopeTo: input.envelopeTo,
    hasAttachment: Boolean(input.attachRaw),
  });

  const replyTarget = mail.replyTo ?? mail.from;

  return {
    from: { address: config.sender.address, name: config.sender.name },
    to: { address: config.destination },
    subject,
    text,
    html,
    ...(replyTarget ? { replyTo: replyTarget } : {}),
    headers: {
      "X-Mail-Assistant-Category": c.category,
      "X-Mail-Assistant-Importance": c.importance,
    },
    ...(input.attachRaw
      ? {
          attachments: [
            { filename: "original.eml", contentType: "message/rfc822", content: input.attachRaw },
          ],
        }
      : {}),
  };
}

interface SummaryHtmlArgs {
  subject: string;
  originalSubject: string;
  c: Classification;
  code: string | undefined;
  signals: Signals;
  mail: ParsedMail;
  when: string;
  envelopeTo: string;
  hasAttachment: boolean;
}

function renderSummaryHtml(a: SummaryHtmlArgs): string {
  const { c, signals } = a;
  const auth = signals.auth;

  const chips = [
    chip(CATEGORY_LABEL[c.category], CATEGORY_TONE[c.category]),
    c.importance === "normal"
      ? ""
      : chip(`重要度${IMPORTANCE_LABEL[c.importance]}`, IMPORTANCE_TONE[c.importance]),
  ]
    .filter(Boolean)
    .join("&nbsp;&nbsp;");

  const header = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:18px;"><tr><td valign="middle">${chips}</td><td valign="middle" align="right">${text(a.when, { size: 12, muted: true })}</td></tr></table>`;

  const hero = card(
    [
      header,
      auth.dmarc === "pass"
        ? ""
        : notice("发件域名未通过 DMARC 校验，可能是冒充。不要轻信其中的链接和付款要求。", "danger"),
      a.code ? codePanel("验证码", a.code) : "",
      text(a.originalSubject, { size: 20, weight: 500, lineHeight: 1.45, margin: "0 0 10px" }),
      text(c.summary, { size: 15, lineHeight: 1.75 }),
      bulletList(c.keyPoints),
      rule("22px 0 18px"),
      a.mail.from
        ? senderRow(a.mail.from.name, a.mail.from.address)
        : text("(未知发件人)", { muted: true }),
    ].join(""),
  );

  const facts: Fact[] = [];
  if (c.keyInfo.amount) facts.push({ label: "金额", value: c.keyInfo.amount });
  if (c.keyInfo.deadline) facts.push({ label: "截止", value: c.keyInfo.deadline });
  if (c.keyInfo.trackingNumber) facts.push({ label: "单号", value: c.keyInfo.trackingNumber });
  const factsCard = facts.length
    ? card(sectionLabel("关键信息") + factTiles(facts), { padding: "20px 28px 22px" })
    : "";

  const authHtml = (["spf", "dkim", "dmarc"] as const)
    .map((k) => status(`${k.toUpperCase()} ${authLabel(auth[k])}`, authTone(auth[k])))
    .join("");

  const details = card(
    detailRows([
      { label: "收件地址", valueHtml: escapeHtml(a.envelopeTo) },
      { label: "鉴权", valueHtml: authHtml },
      {
        label: "分拣",
        valueHtml: escapeHtml(
          `${resolvedByLabel(c.trace?.resolvedBy)}，把握 ${formatPercent(c.confidence)}`,
        ),
      },
    ]),
    { padding: "10px 28px" },
  );

  const footer = text(
    a.hasAttachment
      ? "原邮件见附件 original.eml。直接回复本邮件会发给原发件人。"
      : "直接回复本邮件会发给原发件人。",
    { size: 12, muted: true, lineHeight: 1.6, margin: "6px 4px 0" },
  );

  return emailDocument({
    title: a.subject,
    preheader: c.summary,
    bodyHtml: hero + factsCard + details + footer,
  });
}
