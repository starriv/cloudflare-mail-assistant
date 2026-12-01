import { escapeHtml } from "../../lib/text";
import {
  DARK,
  FONT_MONO,
  FONT_SANS,
  LIGHT,
  type Palette,
  RADIUS,
  TONES_DARK,
  TONES_LIGHT,
  type Tone,
} from "./tokens";

const L = LIGHT;
const TONE_NAMES = Object.keys(TONES_LIGHT) as Tone[];

function darkCss(p: Palette): string {
  const tones = TONE_NAMES.map((t) => {
    const c = TONES_DARK[t];
    return `.mt-chip-${t}{background:${c.bg}!important;color:${c.text}!important}.mt-dot-${t}{background:${c.dot}!important}`;
  }).join("");
  return [
    `body,.mt-page{background:${p.page}!important}`,
    `.mt-card{background:${p.surface}!important;border-color:${p.border}!important}`,
    `.mt-sunken{background:${p.sunken}!important;border-color:${p.border}!important}`,
    `.mt-text{color:${p.text}!important}`,
    `.mt-muted{color:${p.muted}!important}`,
    `.mt-rule{border-color:${p.border}!important}`,
    `.mt-link{color:${p.accent}!important}`,
    tones,
  ].join("");
}

const BASE_CSS = [
  `body{margin:0;padding:0;-webkit-text-size-adjust:100%}`,
  `a{color:${L.accent}}`,
  `@media (max-width:480px){.mt-pad{padding:18px 18px!important}.mt-tile{display:block!important;width:auto!important;margin-bottom:8px!important}.mt-tile-gap{display:none!important}}`,
  `@media (prefers-color-scheme:dark){${darkCss(DARK)}}`,
  `[data-ogsc] .mt-text{color:${DARK.text}!important}[data-ogsc] .mt-muted{color:${DARK.muted}!important}`,
].join("");

export interface DocumentOptions {
  title: string;
  preheader: string;
  bodyHtml: string;
}

export function emailDocument(o: DocumentOptions): string {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${escapeHtml(o.title)}</title><style>${BASE_CSS}</style></head><body class="mt-page" style="margin:0;padding:0;background:${L.page};"><div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(o.preheader)}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="mt-page" style="background:${L.page};"><tr><td align="center" style="padding:28px 12px 36px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;font-family:${FONT_SANS};"><tr><td>${o.bodyHtml}</td></tr></table></td></tr></table></body></html>`;
}

export function card(innerHtml: string, opts: { sunken?: boolean; padding?: string } = {}): string {
  const bg = opts.sunken ? L.sunken : L.surface;
  const cls = opts.sunken ? "mt-sunken" : "mt-card";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 12px;"><tr><td class="${cls} mt-pad" style="background:${bg};border:1px solid ${L.border};border-radius:${RADIUS.card};padding:${opts.padding ?? "24px 28px"};">${innerHtml}</td></tr></table>`;
}

export function chip(label: string, tone: Tone): string {
  const c = TONES_LIGHT[tone];
  return `<span class="mt-chip-${tone}" style="display:inline-block;background:${c.bg};color:${c.text};border-radius:${RADIUS.chip};padding:3px 10px;font-size:12px;line-height:18px;font-weight:500;white-space:nowrap;">${escapeHtml(label)}</span>`;
}

export function status(label: string, tone: Tone): string {
  const c = TONES_LIGHT[tone];
  return `<span style="display:inline-block;white-space:nowrap;margin-right:14px;"><span class="mt-dot-${tone}" style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${c.dot};vertical-align:middle;margin-right:6px;"></span><span class="mt-text" style="font-size:13px;color:${L.text};vertical-align:middle;">${escapeHtml(label)}</span></span>`;
}

export function text(
  content: string,
  opts: {
    size?: number;
    weight?: 400 | 500;
    muted?: boolean;
    lineHeight?: number;
    margin?: string;
    html?: boolean;
  } = {},
): string {
  const size = opts.size ?? 15;
  const color = opts.muted ? L.muted : L.text;
  const cls = opts.muted ? "mt-muted" : "mt-text";
  const body = opts.html ? content : escapeHtml(content);
  return `<div class="${cls}" style="font-size:${size}px;line-height:${opts.lineHeight ?? 1.6};font-weight:${opts.weight ?? 400};color:${color};margin:${opts.margin ?? "0"};">${body}</div>`;
}

export function sectionLabel(label: string): string {
  return text(label, { size: 12, muted: true, margin: "0 0 10px", weight: 500 });
}

export function senderRow(name: string | undefined, address: string): string {
  const display = name?.trim() || address;
  const initial = Array.from(display)[0]?.toUpperCase() ?? "?";
  const t = TONES_LIGHT.info;
  return `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td valign="middle" style="padding-right:12px;"><div class="mt-chip-info" style="width:36px;height:36px;border-radius:50%;background:${t.bg};color:${t.text};font-size:15px;font-weight:500;line-height:36px;text-align:center;">${escapeHtml(initial)}</div></td><td valign="middle">${text(display, { size: 14, weight: 500, lineHeight: 1.4 })}${name?.trim() ? text(address, { size: 13, muted: true, lineHeight: 1.4 }) : ""}</td></tr></table>`;
}

export function rule(margin = "20px 0"): string {
  return `<div class="mt-rule" style="border-top:1px solid ${L.border};margin:${margin};line-height:0;font-size:0;">&nbsp;</div>`;
}

export function bulletList(items: string[]): string {
  if (!items.length) return "";
  const rows = items
    .map(
      (it) =>
        `<tr><td valign="top" style="width:16px;padding:9px 0 0;"><div class="mt-dot-neutral" style="width:5px;height:5px;border-radius:50%;background:${TONES_LIGHT.neutral.dot};"></div></td><td valign="top" style="padding:2px 0;">${text(it, { size: 14, lineHeight: 1.7 })}</td></tr>`,
    )
    .join("");
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:14px;">${rows}</table>`;
}

export interface Fact {
  label: string;
  value: string;
}

export interface TileOptions {
  valueSize?: number;
  stackOnMobile?: boolean;
}

export function factTiles(facts: Fact[], opts: TileOptions = {}): string {
  if (!facts.length) return "";
  const stack = opts.stackOnMobile ?? true;
  const size = opts.valueSize ?? 17;
  const cells = facts
    .map(
      (f) =>
        `<td class="${stack ? "mt-tile " : ""}mt-sunken" valign="top" width="${Math.floor(100 / facts.length)}%" style="background:${L.sunken};border:1px solid ${L.border};border-radius:${RADIUS.tile};padding:14px 16px;">${text(f.label, { size: 12, muted: true, lineHeight: 1.4, margin: "0 0 4px" })}<div class="mt-text" style="font-size:${size}px;line-height:1.3;font-weight:500;color:${L.text};font-variant-numeric:tabular-nums;overflow-wrap:anywhere;">${escapeHtml(f.value)}</div></td>`,
    )
    .join(`<td class="${stack ? "mt-tile-gap" : ""}" style="width:10px;font-size:0;">&nbsp;</td>`);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${cells}</tr></table>`;
}

export function cardHeader(leftHtml: string, rightText: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:6px;"><tr><td valign="middle">${leftHtml}</td><td valign="middle" align="right">${text(rightText, { size: 12, muted: true })}</td></tr></table>`;
}

export interface EntryOptions {
  title: string;
  meta: string;
  metaRight: string;
  bodyHtml?: string;
}

export function entry(o: EntryOptions, first: boolean): string {
  const border = first ? "" : `border-top:1px solid ${L.border};`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td class="mt-rule" style="${border}padding:14px 0;">${text(o.title, { size: 15, weight: 500, lineHeight: 1.5 })}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:2px;"><tr><td valign="top">${text(o.meta, { size: 12, muted: true, lineHeight: 1.5 })}</td><td valign="top" align="right" style="white-space:nowrap;padding-left:12px;"><div class="mt-muted" style="font-size:12px;line-height:1.5;color:${L.muted};font-variant-numeric:tabular-nums;">${escapeHtml(o.metaRight)}</div></td></tr></table>${o.bodyHtml ? `<div class="mt-text" style="font-size:14px;line-height:1.7;color:${L.text};margin-top:6px;">${o.bodyHtml}</div>` : ""}</td></tr></table>`;
}

export function codePanel(label: string, code: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:20px;"><tr><td class="mt-sunken" align="center" style="background:${L.sunken};border:1px solid ${L.border};border-radius:${RADIUS.tile};padding:18px 16px;">${text(label, { size: 12, muted: true, margin: "0 0 6px" })}<div class="mt-text" style="font-family:${FONT_MONO};font-size:30px;line-height:1.2;letter-spacing:6px;font-weight:500;color:${L.text};">${escapeHtml(code)}</div></td></tr></table>`;
}

export function notice(message: string, tone: Tone): string {
  const c = TONES_LIGHT[tone];
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:16px;"><tr><td class="mt-chip-${tone}" style="background:${c.bg};color:${c.text};border-radius:${RADIUS.tile};padding:10px 14px;font-size:13px;line-height:1.5;">${escapeHtml(message)}</td></tr></table>`;
}

export function detailRows(rows: { label: string; valueHtml: string }[]): string {
  const trs = rows
    .map(
      (r, i) =>
        `<tr><td valign="top" class="mt-rule" style="width:72px;padding:10px 12px 10px 0;${i ? `border-top:1px solid ${L.border};` : ""}">${text(r.label, { size: 13, muted: true, lineHeight: 1.5 })}</td><td valign="top" class="mt-rule" style="padding:10px 0;${i ? `border-top:1px solid ${L.border};` : ""}"><div class="mt-text" style="font-size:13px;line-height:1.5;color:${L.text};">${r.valueHtml}</div></td></tr>`,
    )
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${trs}</table>`;
}
