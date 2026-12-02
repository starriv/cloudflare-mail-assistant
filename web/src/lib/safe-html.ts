/**
 * Defense-in-depth client-side HTML insertion following modern-web-guidance
 * (`sanitize-untrusted-html`): uses native `Element.prototype.setHTML` when
 * available, falling back to an identical allowlist DOMParser sanitizer for
 * browsers without native Sanitizer API support (e.g. Safari).
 */

const ALLOWED_ELEMENTS = [
  "a",
  "b",
  "blockquote",
  "br",
  "code",
  "dd",
  "del",
  "div",
  "dl",
  "dt",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "img",
  "li",
  "ol",
  "p",
  "pre",
  "s",
  "small",
  "span",
  "strong",
  "sub",
  "sup",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
  "u",
  "ul",
] as const;

const ALLOWED_ATTRIBUTES = [
  "alt",
  "colspan",
  "height",
  "href",
  "rowspan",
  "src",
  "title",
  "width",
] as const;

const ALLOWED_ELEMENT_SET = new Set<string>(ALLOWED_ELEMENTS);
const ALLOWED_ATTR_SET = new Set<string>(ALLOWED_ATTRIBUTES);

export function safeSetMailHtml(container: HTMLElement, untrustedHtml: string): void {
  if ("setHTML" in Element.prototype) {
    (
      container as HTMLElement & {
        setHTML(
          input: string,
          options?: { sanitizer?: { elements: readonly string[]; attributes: readonly string[] } },
        ): void;
      }
    ).setHTML(untrustedHtml, {
      sanitizer: {
        elements: ALLOWED_ELEMENTS,
        attributes: ALLOWED_ATTRIBUTES,
      },
    });
    hardenLinks(container);
    return;
  }

  // Fallback for Safari / browsers without native Sanitizer API:
  // Parse inertly via DOMParser, strip disallowed elements WITH their content
  // and strip aria-*/data-*/event/unsafe-URL attributes to match native setHTML().
  const doc = new DOMParser().parseFromString(untrustedHtml, "text/html");
  sanitizeNodeTree(doc.body);
  container.replaceChildren(...Array.from(doc.body.childNodes));
  hardenLinks(container);
}

function sanitizeNodeTree(root: ParentNode): void {
  const children = Array.from(root.childNodes);
  for (const node of children) {
    if (node.nodeType === Node.TEXT_NODE) continue;
    if (node.nodeType !== Node.ELEMENT_NODE) {
      node.remove();
      continue;
    }
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (!ALLOWED_ELEMENT_SET.has(tag)) {
      // Match native Sanitizer: remove disallowed element together with its content
      el.remove();
      continue;
    }
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (!ALLOWED_ATTR_SET.has(name)) {
        el.removeAttribute(attr.name);
        continue;
      }
      if ((name === "href" || name === "src") && !isSafeUrl(attr.value, name === "src")) {
        el.removeAttribute(attr.name);
      }
    }
    sanitizeNodeTree(el);
  }
}

function isSafeUrl(raw: string, allowDataImage: boolean): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("#")) return true;
  if (allowDataImage && /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,/i.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed, "https://mail.invalid");
    return (
      parsed.protocol === "https:" || parsed.protocol === "http:" || parsed.protocol === "mailto:"
    );
  } catch {
    return false;
  }
}

function hardenLinks(container: HTMLElement): void {
  for (const a of Array.from(container.querySelectorAll("a"))) {
    a.setAttribute("target", "_blank");
    a.setAttribute("rel", "noopener noreferrer");
  }
}
