export interface RemoteImageInfo {
  url: string;
  alt: string | null;
  width: number | null;
  height: number | null;
  hidden: boolean;
}

export interface SanitizedMailHtml {
  html: string;
  hasRemoteImages: boolean;
  remoteImages: RemoteImageInfo[];
}

/**
 * 邮件 HTML 白名单净化。
 *
 * 不用正则「删掉坏东西」，而是把输入切成 token 后只重新序列化白名单内的标签和属性：
 * 文本里的 `<` `>` 全部转义，属性值统一用双引号输出并转义。即使分词与浏览器有出入，
 * 输出也只可能包含白名单标签和属性，因此不会出现事件处理器、脚本或未拦截的外部资源。
 * 唯一可能加载外部资源的位置是 `<img src>`，默认改写为 `data-blocked-src`。
 */

const ALLOWED_TAGS = new Set([
  "a",
  "abbr",
  "address",
  "b",
  "bdi",
  "bdo",
  "big",
  "blockquote",
  "br",
  "caption",
  "center",
  "cite",
  "code",
  "col",
  "colgroup",
  "dd",
  "del",
  "dfn",
  "div",
  "dl",
  "dt",
  "em",
  "figcaption",
  "figure",
  "font",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "img",
  "ins",
  "kbd",
  "li",
  "mark",
  "ol",
  "p",
  "pre",
  "q",
  "s",
  "samp",
  "small",
  "span",
  "strike",
  "strong",
  "style",
  "sub",
  "sup",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "time",
  "tr",
  "tt",
  "u",
  "ul",
  "var",
  "wbr",
]);

const VOID_TAGS = new Set(["br", "col", "hr", "img", "wbr"]);

/** 内容按原始文本解析的元素：内容整体丢弃（style 单独校验后保留） */
const RAW_TEXT_TAGS = new Set([
  "script",
  "style",
  "textarea",
  "title",
  "xmp",
  "iframe",
  "noembed",
  "noframes",
  "noscript",
]);

/** 连同子内容一起丢弃的普通元素 */
const DROP_WITH_CONTENT_TAGS = new Set(["svg", "math", "object", "applet", "template", "select"]);

const GLOBAL_ATTRS = new Set(["align", "dir", "lang", "title", "class", "style"]);
const TAG_ATTRS: Record<string, ReadonlySet<string>> = {
  a: new Set(["href", "name"]),
  img: new Set(["src", "alt", "width", "height", "border", "hspace", "vspace"]),
  table: new Set(["width", "border", "cellpadding", "cellspacing", "bgcolor", "height"]),
  td: new Set(["width", "height", "colspan", "rowspan", "valign", "bgcolor", "nowrap"]),
  th: new Set(["width", "height", "colspan", "rowspan", "valign", "bgcolor", "nowrap", "scope"]),
  tr: new Set(["valign", "bgcolor", "height"]),
  tbody: new Set(["valign"]),
  thead: new Set(["valign"]),
  tfoot: new Set(["valign"]),
  col: new Set(["span", "width", "valign"]),
  colgroup: new Set(["span", "width", "valign"]),
  font: new Set(["color", "face", "size"]),
  ol: new Set(["start", "type", "reversed"]),
  ul: new Set(["type"]),
  li: new Set(["value", "type"]),
  hr: new Set(["width", "size", "noshade", "color"]),
  div: new Set(["bgcolor"]),
  time: new Set(["datetime"]),
};

const DANGEROUS_CSS =
  /\\|url\s*\(|image-set\s*\(|(?:^|[^-])image\s*\(|expression\s*\(|javascript\s*:|vbscript\s*:|@import|behavior\s*:|-moz-binding|<\//i;

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  colon: ":",
  tab: "\t",
  newline: "\n",
  sol: "/",
  lpar: "(",
  rpar: ")",
  period: ".",
  comma: ",",
  excl: "!",
  num: "#",
  percnt: "%",
  equals: "=",
  quest: "?",
  copy: "©",
  reg: "®",
  trade: "™",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  bull: "•",
  middot: "·",
  laquo: "«",
  raquo: "»",
  euro: "€",
  pound: "£",
  yen: "¥",
  cent: "¢",
  times: "×",
  divide: "÷",
  zwnj: "‌",
  zwj: "‍",
  shy: "­",
};

interface Attr {
  name: string;
  value: string;
}

export function sanitizeMailHtml(
  rawHtml: string,
  options: { allowRemoteImages?: boolean } = {},
): SanitizedMailHtml {
  const input = rawHtml.replace(/\0/g, "");
  const out: string[] = [];
  let hasRemoteImages = false;
  const remoteImages: RemoteImageInfo[] = [];
  // 处于「连同内容丢弃」的元素内部时记录其标签名与嵌套深度
  let skip: { tag: string; depth: number } | null = null;
  let i = 0;
  const n = input.length;

  while (i < n) {
    const lt = input.indexOf("<", i);
    if (lt === -1) {
      if (!skip) out.push(escapeText(input.slice(i)));
      break;
    }
    if (lt > i && !skip) out.push(escapeText(input.slice(i, lt)));
    i = lt;

    const next = input[i + 1] ?? "";

    // 注释 / doctype / 处理指令：整体丢弃
    if (input.startsWith("<!--", i)) {
      const end = input.indexOf("-->", i + 4);
      i = end === -1 ? n : end + 3;
      continue;
    }
    if (next === "!" || next === "?") {
      const end = input.indexOf(">", i + 2);
      i = end === -1 ? n : end + 1;
      continue;
    }

    // 结束标签
    if (next === "/" && isAsciiAlpha(input[i + 2] ?? "")) {
      const nameEnd = scanName(input, i + 2);
      const name = input.slice(i + 2, nameEnd).toLowerCase();
      const gt = input.indexOf(">", nameEnd);
      i = gt === -1 ? n : gt + 1;
      if (skip) {
        if (name === skip.tag && --skip.depth === 0) skip = null;
        continue;
      }
      const tag = name === "image" ? "img" : name;
      if (ALLOWED_TAGS.has(tag) && !VOID_TAGS.has(tag)) out.push(`</${tag}>`);
      continue;
    }

    // 开始标签
    if (isAsciiAlpha(next)) {
      const parsed = parseStartTag(input, i + 1);
      if (!parsed) {
        // 标签直到结尾都没闭合：浏览器同样会丢弃
        i = n;
        break;
      }
      i = parsed.end;
      const name = parsed.name;

      if (skip) {
        if (name === skip.tag && !parsed.selfClosing) skip.depth++;
        continue;
      }

      if (name === "plaintext") {
        i = n;
        break;
      }

      if (RAW_TEXT_TAGS.has(name)) {
        const close = findRawTextEnd(input, i, name);
        const content = input.slice(i, close.contentEnd);
        i = close.end;
        if (name === "style" && !DANGEROUS_CSS.test(content) && !content.includes("<")) {
          out.push(`<style>${content}</style>`);
        }
        continue;
      }

      if (DROP_WITH_CONTENT_TAGS.has(name)) {
        if (!parsed.selfClosing) skip = { tag: name, depth: 1 };
        continue;
      }

      // 浏览器把 <image> 当作 <img> 解析
      const tag = name === "image" ? "img" : name;
      if (!ALLOWED_TAGS.has(tag)) continue;

      const rendered = renderStartTag(tag, parsed.attrs, options.allowRemoteImages === true);
      if (rendered.remoteImage) hasRemoteImages = true;
      if (rendered.remoteImageInfo) remoteImages.push(rendered.remoteImageInfo);
      if (rendered.html) out.push(rendered.html);
      continue;
    }

    // 不构成标签的 `<`
    if (!skip) out.push("&lt;");
    i += 1;
  }

  return { html: out.join(""), hasRemoteImages, remoteImages };
}

function parsePixelDim(raw: string): number | null {
  const m = /^\s*(\d+)(?:px)?\s*$/i.exec(raw);
  if (!m?.[1]) return null;
  const n = Number.parseInt(m[1], 10);
  return Number.isSafeInteger(n) ? n : null;
}

function parseImgStyleTraits(styleText: string): {
  width: number | null;
  height: number | null;
  hidden: boolean;
} {
  let width: number | null = null;
  let height: number | null = null;
  let hidden = false;

  for (const decl of styleText.split(";")) {
    const colon = decl.indexOf(":");
    if (colon === -1) continue;
    const prop = decl.slice(0, colon).trim().toLowerCase();
    const val = decl
      .slice(colon + 1)
      .replace(/\s*!important\s*$/i, "")
      .trim()
      .toLowerCase();
    if (prop === "width") {
      width = parsePixelDim(val);
    } else if (prop === "height") {
      height = parsePixelDim(val);
    } else if (
      (prop === "display" && val === "none") ||
      (prop === "visibility" && val === "hidden") ||
      (prop === "opacity" && /^0(?:\.0+)?$/.test(val))
    ) {
      hidden = true;
    }
  }

  return { width, height, hidden };
}

function renderStartTag(
  tag: string,
  attrs: Attr[],
  allowRemoteImages: boolean,
): { html: string | null; remoteImage: boolean; remoteImageInfo: RemoteImageInfo | null } {
  const allowed = TAG_ATTRS[tag];
  const parts: string[] = [];
  const seen = new Set<string>();
  let remoteImage = false;
  let remoteSrc: string | null = null;
  let imgAlt: string | null = null;
  let imgWidth: number | null = null;
  let imgHeight: number | null = null;
  let styleWidth: number | null = null;
  let styleHeight: number | null = null;
  let imgHidden = false;

  for (const attr of attrs) {
    // 与浏览器一致：重复属性只取第一个
    if (seen.has(attr.name)) continue;
    seen.add(attr.name);
    if (!GLOBAL_ATTRS.has(attr.name) && !allowed?.has(attr.name)) continue;

    // 需要校验的属性先解码实体，再以转义后的解码值输出：浏览器看到的值与校验的值一致
    const decoded = decodeEntities(attr.value);

    if (tag === "img") {
      if (attr.name === "alt") {
        const trimmed = decoded.trim();
        imgAlt = trimmed || null;
      } else if (attr.name === "width") {
        imgWidth = parsePixelDim(decoded);
      } else if (attr.name === "height") {
        imgHeight = parsePixelDim(decoded);
      }
    }

    if (attr.name === "style") {
      if (DANGEROUS_CSS.test(decoded)) continue;
      if (tag === "img") {
        const traits = parseImgStyleTraits(decoded);
        styleWidth = traits.width;
        styleHeight = traits.height;
        imgHidden = traits.hidden;
      }
      parts.push(`style="${escapeAttr(decoded)}"`);
      continue;
    }

    if (attr.name === "href") {
      const url = safeUrl(decoded, "href");
      if (url) parts.push(`href="${escapeAttr(url)}"`);
      continue;
    }

    if (attr.name === "src") {
      const url = safeUrl(decoded, "src");
      if (!url) continue;
      if (/^https?:/i.test(url)) {
        remoteImage = true;
        if (tag === "img") remoteSrc = url;
        parts.push(
          allowRemoteImages ? `src="${escapeAttr(url)}"` : `data-blocked-src="${escapeAttr(url)}"`,
        );
      } else {
        parts.push(`src="${escapeAttr(url)}"`);
      }
      continue;
    }

    // 普通展示属性保留原始实体，浏览器自行解码；只需保证不跳出双引号
    parts.push(
      `${attr.name}="${attr.value.replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}"`,
    );
  }

  if (tag === "a") parts.push('target="_blank"', 'rel="noopener noreferrer"');
  return {
    html: `<${tag}${parts.map((p) => ` ${p}`).join("")}>`,
    remoteImage,
    remoteImageInfo:
      tag === "img" && remoteSrc
        ? {
            url: remoteSrc,
            alt: imgAlt,
            width: imgWidth ?? styleWidth,
            height: imgHeight ?? styleHeight,
            hidden: imgHidden,
          }
        : null,
  };
}

/** 返回规范化后可安全输出的 URL，不安全时返回 null */
function safeUrl(value: string, kind: "href" | "src"): string | null {
  // 浏览器会忽略 URL 中的制表与换行，并去除首尾控制字符和空格
  let url = trimC0AndSpace(value.replace(/[\t\n\r]/g, ""));
  if (!url) return null;
  if (url.startsWith("//")) url = `https:${url}`;

  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url)?.[1]?.toLowerCase();
  if (kind === "href") {
    if (!scheme) return url.startsWith("#") ? url : null;
    return ["http", "https", "mailto", "tel"].includes(scheme) ? url : null;
  }
  if (!scheme) return null;
  if (scheme === "http" || scheme === "https" || scheme === "cid") return url;
  if (
    scheme === "data" &&
    /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]*$/i.test(url)
  ) {
    return url;
  }
  return null;
}

/** 去除首尾 C0 控制字符与空格（U+0000–U+0020），与 URL 解析器一致 */
function trimC0AndSpace(v: string): string {
  let start = 0;
  let end = v.length;
  while (start < end && v.charCodeAt(start) <= 0x20) start++;
  while (end > start && v.charCodeAt(end - 1) <= 0x20) end--;
  return v.slice(start, end);
}

function parseStartTag(
  s: string,
  start: number,
): { name: string; attrs: Attr[]; selfClosing: boolean; end: number } | null {
  const n = s.length;
  const nameEnd = scanName(s, start);
  const name = s.slice(start, nameEnd).toLowerCase();
  const attrs: Attr[] = [];
  let i = nameEnd;
  let selfClosing = false;

  while (i < n) {
    const c = s[i] as string;
    if (isSpace(c)) {
      i++;
      continue;
    }
    if (c === ">") return { name, attrs, selfClosing, end: i + 1 };
    if (c === "/") {
      selfClosing = s[i + 1] === ">";
      i++;
      continue;
    }

    // 属性名：直到空白、/、>、=（首字符为 = 时按规范视为名称的一部分）
    const nameStart = i;
    i++;
    while (i < n && !isSpace(s[i] as string) && s[i] !== "/" && s[i] !== ">" && s[i] !== "=") {
      i++;
    }
    const attrName = s.slice(nameStart, i).toLowerCase();
    while (i < n && isSpace(s[i] as string)) i++;

    let value = "";
    if (s[i] === "=") {
      i++;
      while (i < n && isSpace(s[i] as string)) i++;
      const q = s[i];
      if (q === '"' || q === "'") {
        const close = s.indexOf(q, i + 1);
        if (close === -1) return null;
        value = s.slice(i + 1, close);
        i = close + 1;
      } else {
        const vStart = i;
        while (i < n && !isSpace(s[i] as string) && s[i] !== ">") i++;
        value = s.slice(vStart, i);
      }
    }
    attrs.push({ name: attrName, value });
  }
  return null;
}

function findRawTextEnd(s: string, from: number, tag: string): { contentEnd: number; end: number } {
  const lower = s.toLowerCase();
  let idx = from;
  while (true) {
    const found = lower.indexOf(`</${tag}`, idx);
    if (found === -1) return { contentEnd: s.length, end: s.length };
    const after = s[found + 2 + tag.length] ?? "";
    if (after === "" || after === ">" || after === "/" || isSpace(after)) {
      const gt = s.indexOf(">", found);
      return { contentEnd: found, end: gt === -1 ? s.length : gt + 1 };
    }
    idx = found + 2;
  }
}

function scanName(s: string, start: number): number {
  let i = start;
  while (i < s.length && !isSpace(s[i] as string) && s[i] !== "/" && s[i] !== ">") i++;
  return i;
}

function decodeEntities(v: string): string {
  return v.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z][a-z0-9]*);?/gi, (m, body: string) => {
    if (body[0] === "#") {
      const code =
        body[1] === "x" || body[1] === "X"
          ? Number.parseInt(body.slice(2), 16)
          : Number.parseInt(body.slice(1), 10);
      if (
        !Number.isFinite(code) ||
        code <= 0 ||
        code > 0x10ffff ||
        (code >= 0xd800 && code <= 0xdfff)
      ) {
        return "�";
      }
      return String.fromCodePoint(code);
    }
    const named = NAMED_ENTITIES[body.toLowerCase()];
    // 未收录的命名实体保持字面量；输出时 & 会被转义，浏览器看到的值与这里校验的一致
    return named !== undefined && (m.endsWith(";") || /^(?:amp|lt|gt|quot)$/i.test(body))
      ? named
      : m;
  });
}

function escapeText(s: string): string {
  return s.replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttr(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function isSpace(c: string): boolean {
  return c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f";
}

function isAsciiAlpha(c: string): boolean {
  return /^[a-z]$/i.test(c);
}
