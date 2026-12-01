import type { AuthStatus } from "../../domain/types";
import { truncate as clip } from "../../lib/text";
import { authLabel } from "../../render/labels";
import type { Template } from "../channel";
import type { DigestGroup, DigestItem, DigestNotice, SummaryNotice } from "../notice";
import type { InlineButton } from "./api";

export interface TelegramMessage {
  text: string;
  silent: boolean;
  buttons: InlineButton[];
}

export interface TelegramTemplateOptions {
  dashboardUrl: string | null;
  quietNonUrgent: boolean;
}

export const MAX_TEXT = 4000;

export function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function hashtag(s: string): string {
  return `#${s.replace(/[^\p{L}\p{N}_]/gu, "")}`;
}

function dashboardLink(
  base: string | null,
  query: Record<string, string> = {},
  subpage = "",
): string | null {
  if (!base) return null;
  const qs = new URLSearchParams(query).toString();
  const path = subpage ? `/dashboard/${subpage}` : "/dashboard/";
  return `${base.replace(/\/+$/, "")}${path}${qs ? `?${qs}` : ""}`;
}

function factValue(label: string, value: string): string {
  return label === "单号" || label === "金额" ? `<code>${esc(value)}</code>` : esc(value);
}

function authLine(auth: { spf: AuthStatus; dkim: AuthStatus; dmarc: AuthStatus }): string {
  return (["spf", "dkim", "dmarc"] as const)
    .map((k) => `${k.toUpperCase()} ${authLabel(auth[k])}`)
    .join(" · ");
}

export function summaryTemplate(
  opts: TelegramTemplateOptions,
): Template<SummaryNotice, TelegramMessage> {
  return {
    render(n) {
      const senderShort = n.sender
        ? esc(clip(n.sender.name || n.sender.address, 60))
        : "(未知发件人)";
      const senderFull = n.sender
        ? `${n.sender.name ? `${esc(n.sender.name)} ` : ""}&lt;${esc(n.sender.address)}&gt;`
        : "(未知发件人)";
      const tags = [hashtag(n.categoryLabel), ...(n.importance === "high" ? ["#重要"] : [])].join(
        " ",
      );

      const build = (summaryMax: number, points: number, withDetails: boolean) => {
        const lines: string[] = [];
        if (n.code) {
          // Telegram 不支持 <tg-spoiler> 与 <code> 嵌套，嵌套时遮罩会失效
          lines.push(
            `验证码 <tg-spoiler>${esc(n.code)}</tg-spoiler>`,
            `<b>${esc(clip(n.subject, 120))}</b>`,
          );
        } else {
          lines.push(`<b>${esc(clip(n.subject, 120))}</b>`);
        }
        lines.push(senderShort);
        if (n.spoofWarning) {
          lines.push(
            "",
            "<b>注意：发件域名未通过 DMARC 校验，可能是冒充。</b>不要轻信其中的链接和付款要求。",
          );
        }
        if (n.summary)
          lines.push("", `<blockquote>${esc(clip(n.summary, summaryMax))}</blockquote>`);
        if (n.facts.length) {
          lines.push(
            "",
            ...n.facts.map((f) => `<b>${esc(f.label)}</b> ${factValue(f.label, f.value)}`),
          );
        }
        if (withDetails) {
          const details = [
            ...(points && n.keyPoints.length
              ? [
                  "<b>要点</b>",
                  ...n.keyPoints.slice(0, points).map((p) => `• ${esc(clip(p, 200))}`),
                  "",
                ]
              : []),
            `发件人 ${senderFull}`,
            `收件 ${esc(n.envelopeTo)}`,
            `鉴权 ${authLine(n.auth)}`,
            `分拣 ${esc(n.path)} · 把握 ${Math.round(n.confidence * 100)}%`,
          ];
          lines.push("", `<blockquote expandable>${details.join("\n")}</blockquote>`);
        }
        lines.push("", `${tags} · ${esc(n.when)}`);
        return lines.join("\n");
      };

      let text = build(600, 5, true);
      if (text.length > MAX_TEXT) text = build(300, 3, true);
      if (text.length > MAX_TEXT) text = build(200, 0, false);

      const buttons: InlineButton[] = [];
      if (n.code) buttons.push({ text: "复制验证码", copy_text: { text: n.code } });
      const url = n.id
        ? dashboardLink(opts.dashboardUrl, { id: n.id }, "messages")
        : dashboardLink(opts.dashboardUrl);
      if (url) buttons.push({ text: "在看板中查看", url });

      return {
        text,
        silent: opts.quietNonUrgent && !n.urgent,
        buttons,
      };
    },
  };
}

const VISIBLE_PER_GROUP = 3;

function itemLine(i: DigestItem, withSummary: boolean): string {
  const head = `• <b>${esc(clip(i.subject, 70))}</b>`;
  const meta = `  ${esc(clip(i.sender, 40))} · ${esc(i.time)}`;
  return withSummary && i.summary
    ? `${head}\n${meta}\n  ${esc(clip(i.summary, 110))}`
    : `${head}\n${meta}`;
}

function groupBlock(header: string, items: string[]): string {
  const shown = items.slice(0, VISIBLE_PER_GROUP);
  const folded = items.slice(VISIBLE_PER_GROUP);
  return [
    header,
    ...shown,
    ...(folded.length
      ? [`<blockquote expandable>另外 ${folded.length} 封\n${folded.join("\n")}</blockquote>`]
      : []),
  ].join("\n");
}

export function digestTemplate(
  opts: TelegramTemplateOptions,
): Template<DigestNotice, TelegramMessage> {
  return {
    render(n) {
      const head = [
        `<b>邮件日报 · ${esc(n.date)}</b>`,
        `待看 <b>${n.counts.pending}</b> · 隔离 <b>${n.counts.quarantined}</b> · 已即时推送 <b>${n.counts.forwarded}</b>`,
        ...(n.modelLine ? [`<i>${esc(n.modelLine)}</i>`] : []),
      ].join("\n");
      const tail = "#日报";

      const groupText = (g: DigestGroup, withSummary: boolean) =>
        groupBlock(
          `<b>${esc(g.label)}</b> ${g.items.length}`,
          g.items.map((i) => itemLine(i, withSummary)),
        );
      const quarantineText = (withReason: boolean) =>
        groupBlock(
          `<b>已隔离</b> ${n.quarantined.length}`,
          n.quarantined.map(
            (i) =>
              `${itemLine(i, false)}${withReason ? `\n  原因：${esc(clip(i.reason, 60))}` : ""}`,
          ),
        );

      const attempt = (withSummary: boolean, withReason: boolean) => {
        const blocks = [
          ...n.groups.map((g) => groupText(g, withSummary)),
          ...(n.quarantined.length ? [quarantineText(withReason)] : []),
        ];
        return { blocks, text: [head, ...blocks, tail].join("\n\n") };
      };
      let { blocks, text } = attempt(true, true);
      if (text.length > MAX_TEXT) ({ blocks, text } = attempt(false, true));
      if (text.length > MAX_TEXT) ({ blocks, text } = attempt(false, false));
      if (text.length > MAX_TEXT) {
        const kept: string[] = [];
        let size = head.length + tail.length + 120;
        for (const b of blocks) {
          if (size + b.length + 2 > MAX_TEXT) break;
          kept.push(b);
          size += b.length + 2;
        }
        const listed = kept.join("\n").match(/^• /gm)?.length ?? 0;
        const total = n.counts.pending + n.counts.quarantined;
        text = [
          head,
          ...kept,
          `<i>另有 ${total - listed} 封没有列出，完整内容见日报邮件或看板。</i>`,
          tail,
        ].join("\n\n");
      }
      if (!n.groups.length && !n.quarantined.length) {
        text = [head, "没有需要看的邮件。", tail].join("\n\n");
      }

      const buttons: InlineButton[] = [];
      const home = dashboardLink(opts.dashboardUrl);
      if (home) buttons.push({ text: "打开看板", url: home });
      const quarantine = dashboardLink(opts.dashboardUrl, { action: "quarantine" }, "messages");
      if (quarantine && n.counts.quarantined) buttons.push({ text: "查看隔离区", url: quarantine });

      return {
        text,
        silent: opts.quietNonUrgent,
        buttons,
      };
    },
  };
}
