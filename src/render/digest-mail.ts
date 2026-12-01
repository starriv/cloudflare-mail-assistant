import type { Config } from "../config";
import type { Category, MessageRecord } from "../domain/types";
import { formatAddress } from "../lib/address";
import { escapeHtml } from "../lib/text";
import { groupByCategory } from "../notify/notice";
import type { OutgoingMail } from "../ports";
import { formatDate, formatTime } from "./format";
import { CATEGORY_LABEL, CATEGORY_TONE } from "./labels";
import {
  card,
  cardHeader,
  chip,
  emailDocument,
  entry,
  factTiles,
  sectionLabel,
  text,
} from "./ui/components";

export interface DigestInput {
  records: MessageRecord[];
  now: Date;
  config: Pick<Config, "sender" | "destination" | "timezone">;
  perGroupLimit?: number;
}

export function renderDigestMail(input: DigestInput): OutgoingMail {
  const { records, config } = input;
  const limit = input.perGroupLimit ?? 30;
  const tz = config.timezone;

  const pending = records.filter((r) => r.action === "digest");
  const quarantined = records.filter((r) => r.action === "quarantine");
  const forwarded = records.filter((r) => r.action === "forward");
  const classified = records.filter((r) => r.classifierTrace);
  const escalated = classified.filter((r) => r.classifierTrace?.escalation).length;
  const modelLine = classified.length
    ? `AI 分类 ${classified.length} 封，其中 ${escalated} 封交给通用模型复核。`
    : "";

  const groups = groupByCategory(pending);
  const date = formatDate(input.now, tz);
  const subject = `邮件日报 ${date}：${pending.length} 封待看，${quarantined.length} 封已隔离`;

  const sender = (r: MessageRecord) =>
    formatAddress({ address: r.fromAddress, ...(r.fromName ? { name: r.fromName } : {}) });
  const time = (r: MessageRecord) => formatTime(new Date(r.receivedAt), tz);
  const more = (n: number) => (n > limit ? n - limit : 0);

  const text: string[] = [
    `即时推送 ${forwarded.length} 封，收进日报 ${pending.length} 封，隔离 ${quarantined.length} 封。`,
    ...(modelLine ? [modelLine] : []),
    "",
  ];
  for (const [cat, items] of groups) {
    text.push(`【${CATEGORY_LABEL[cat]}】${items.length} 封`);
    for (const r of items.slice(0, limit)) {
      text.push(`- ${time(r)} ${sender(r)}`, `  ${r.subject || "(无主题)"}`);
      if (r.summary) text.push(`  ${r.summary}`);
    }
    if (more(items.length)) text.push(`  另有 ${more(items.length)} 封未列出`);
    text.push("");
  }
  if (quarantined.length) {
    text.push(`【已隔离】${quarantined.length} 封`);
    for (const r of quarantined.slice(0, limit)) {
      text.push(
        `- ${time(r)} ${sender(r)}`,
        `  ${r.subject || "(无主题)"}`,
        `  原因：${r.decisionReason}`,
      );
    }
    if (more(quarantined.length)) text.push(`  另有 ${more(quarantined.length)} 封未列出`);
    text.push(
      "",
      "隔离邮件的原文保存在 R2，到期自动删除。若有误判，在看板的规则页把发件人设为信任。",
      "",
    );
  }
  if (forwarded.length) {
    text.push(`【已即时推送】${forwarded.length} 封`);
    for (const r of forwarded.slice(0, limit)) text.push(`- ${time(r)} ${r.subject || "(无主题)"}`);
  }

  const html = renderDigestHtml({
    subject,
    date,
    groups,
    pending,
    quarantined,
    forwarded,
    modelLine,
    limit,
    sender,
    time,
  });

  return {
    from: { address: config.sender.address, name: config.sender.name },
    to: { address: config.destination },
    subject,
    text: text.join("\n").trimEnd(),
    html,
    headers: { "X-Mail-Assistant-Category": "digest" },
  };
}

interface DigestHtmlArgs {
  subject: string;
  date: string;
  groups: [Category, MessageRecord[]][];
  pending: MessageRecord[];
  quarantined: MessageRecord[];
  forwarded: MessageRecord[];
  modelLine: string;
  limit: number;
  sender: (r: MessageRecord) => string;
  time: (r: MessageRecord) => string;
}

function renderDigestHtml(a: DigestHtmlArgs): string {
  const subjectOf = (r: MessageRecord) => r.subject || "(无主题)";
  const moreLine = (n: number) =>
    n > a.limit
      ? text(`另有 ${n - a.limit} 封未列出`, { size: 12, muted: true, margin: "4px 0 0" })
      : "";
  const entries = (items: MessageRecord[], body: (r: MessageRecord) => string | undefined) =>
    items
      .slice(0, a.limit)
      .map((r, i) => {
        const b = body(r);
        return entry(
          {
            title: subjectOf(r),
            meta: a.sender(r),
            metaRight: a.time(r),
            ...(b ? { bodyHtml: b } : {}),
          },
          i === 0,
        );
      })
      .join("") + moreLine(items.length);

  const overview = card(
    [
      sectionLabel("邮件日报"),
      text(a.date, { size: 22, weight: 500, lineHeight: 1.3, margin: "0 0 18px" }),
      factTiles(
        [
          { label: "待看", value: String(a.pending.length) },
          { label: "已隔离", value: String(a.quarantined.length) },
          { label: "已即时推送", value: String(a.forwarded.length) },
        ],
        { valueSize: 24, stackOnMobile: false },
      ),
      a.modelLine ? text(a.modelLine, { size: 12, muted: true, margin: "14px 0 0" }) : "",
    ].join(""),
  );

  const groupCards = a.groups.map(([cat, items]) =>
    card(
      cardHeader(chip(CATEGORY_LABEL[cat], CATEGORY_TONE[cat]), `${items.length} 封`) +
        entries(items, (r) => (r.summary ? escapeHtml(r.summary) : undefined)),
      { padding: "20px 28px 12px" },
    ),
  );

  const quarantineCard = a.quarantined.length
    ? card(
        cardHeader(chip("已隔离", "danger"), `${a.quarantined.length} 封`) +
          entries(
            a.quarantined,
            (r) =>
              `<span class="mt-muted" style="font-size:13px;">原因：${escapeHtml(r.decisionReason)}</span>`,
          ) +
          text("原文保存在 R2，到期自动删除。若有误判，在看板的规则页把发件人设为信任。", {
            size: 12,
            muted: true,
            margin: "8px 0 8px",
          }),
        { padding: "20px 28px 12px" },
      )
    : "";

  const forwardedCard = a.forwarded.length
    ? card(
        cardHeader(chip("已即时推送", "info"), `${a.forwarded.length} 封`) +
          entries(a.forwarded, () => undefined),
        { padding: "20px 28px 12px" },
      )
    : "";

  const empty = a.pending.length
    ? ""
    : card(text("今天没有需要补看的邮件。", { size: 14, muted: true }), { padding: "18px 28px" });

  return emailDocument({
    title: a.subject,
    preheader: `${a.pending.length} 封待看，${a.quarantined.length} 封已隔离，${a.forwarded.length} 封已即时推送`,
    bodyHtml: overview + empty + groupCards.join("") + quarantineCard + forwardedCard,
  });
}
