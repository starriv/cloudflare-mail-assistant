import type { AuthStatus } from "../../domain/types";
import { truncate as clip } from "../../lib/text";
import { authLabel } from "../../render/labels";
import type { Template } from "../channel";
import type { SummaryNotice } from "../notice";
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
      // 在转义和截断前处理重复出现的验证码，避免泄露在主题、摘要和通知预览里。
      const hideCode = (value: string) => (n.code ? value.replaceAll(n.code, "••••••") : value);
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
            `<b>${esc(clip(hideCode(n.subject), 120))}</b>`,
          );
        } else {
          lines.push(`<b>${esc(clip(hideCode(n.subject), 120))}</b>`);
        }
        lines.push(senderShort);
        if (n.spoofWarning) {
          lines.push(
            "",
            "<b>注意：发件域名未通过 DMARC 校验，可能是冒充。</b>不要轻信其中的链接和付款要求。",
          );
        }
        if (n.summary)
          lines.push("", `<blockquote>${esc(clip(hideCode(n.summary), summaryMax))}</blockquote>`);
        if (n.facts.length) {
          lines.push(
            "",
            ...n.facts.map(
              (f) => `<b>${esc(f.label)}</b> ${factValue(f.label, clip(hideCode(f.value), 72))}`,
            ),
          );
        }
        if (withDetails) {
          const details = [
            ...(points && n.keyPoints.length
              ? [
                  "<b>要点</b>",
                  ...n.keyPoints.slice(0, points).map((p) => `• ${esc(clip(hideCode(p), 200))}`),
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
      if (n.code && n.code.length <= 256)
        buttons.push({ text: "复制验证码", copy_text: { text: n.code } });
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
