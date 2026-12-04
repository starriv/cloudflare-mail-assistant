/**
 * Defense-in-depth client-side HTML insertion following modern-web-guidance
 * (`sanitize-untrusted-html`). The server already whitelists mail HTML
 * (`src/mail/sanitize-html.ts`); this layer re-checks it in the browser.
 *
 * Unknown elements are unwrapped (their children are kept) rather than removed:
 * marketing mail routinely wraps the whole body in `<center>`, `<font>` or
 * vendor tags, and removing the wrapper would drop the entire message. Only
 * elements whose content is code, CSS or embedded documents are removed with
 * their content.
 *
 * The tree is first cleaned inertly via DOMParser; when the native
 * `Element.prototype.setHTML` exists it is still used for the final insert.
 */

const ALLOWED_ELEMENTS = [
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
] as const;

/**
 * Presentational attributes only. `style`, `class`, `bgcolor`, and `color` stay
 * out: in the dashboard's light DOM they could position content over the app UI,
 * pick up the app's own utility classes, or clash with theme-adaptive
 * light/dark text contrast when `style` is stripped.
 */
const ALLOWED_ATTRIBUTES = [
  "align",
  "alt",
  "border",
  "cellpadding",
  "cellspacing",
  "colspan",
  "datetime",
  "dir",
  "face",
  "height",
  "href",
  "lang",
  "rowspan",
  "size",
  "span",
  "src",
  "start",
  "title",
  "type",
  "valign",
  "width",
] as const;

/**
 * Removed together with their content: code, CSS, embedded documents/media,
 * form controls, and raw-text/metadata blocks.
 */
const DROP_WITH_CONTENT = new Set([
  "applet",
  "audio",
  "base",
  "canvas",
  "datalist",
  "embed",
  "frame",
  "frameset",
  "head",
  "iframe",
  "input",
  "link",
  "math",
  "meta",
  "noembed",
  "noframes",
  "noscript",
  "object",
  "optgroup",
  "option",
  "plaintext",
  "script",
  "select",
  "style",
  "svg",
  "template",
  "textarea",
  "title",
  "video",
  "xml",
  "xmp",
]);

const ALLOWED_ELEMENT_SET = new Set<string>(ALLOWED_ELEMENTS);
const ALLOWED_ATTR_SET = new Set<string>(ALLOWED_ATTRIBUTES);

export function safeSetMailHtml(container: HTMLElement, untrustedHtml: string): void {
  const doc = new DOMParser().parseFromString(untrustedHtml, "text/html");
  sanitizeNodeTree(doc.body);

  if ("setHTML" in Element.prototype) {
    (
      container as HTMLElement & {
        setHTML(
          input: string,
          options?: { sanitizer?: { elements: readonly string[]; attributes: readonly string[] } },
        ): void;
      }
    ).setHTML(doc.body.innerHTML, {
      sanitizer: {
        elements: ALLOWED_ELEMENTS,
        attributes: ALLOWED_ATTRIBUTES,
      },
    });
  } else {
    container.replaceChildren(extractChildren(doc.body, doc));
  }
  hardenLinks(container);
}

export function sanitizeNodeTree(root: ParentNode): void {
  for (const node of Array.from(root.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) continue;
    if (node.nodeType !== Node.ELEMENT_NODE) {
      node.remove();
      continue;
    }
    const el = node as Element;
    const tag = el.localName.toLowerCase();
    if (DROP_WITH_CONTENT.has(tag) || el.namespaceURI !== "http://www.w3.org/1999/xhtml") {
      el.remove();
      continue;
    }
    // Clean the subtree first so unwrapped children are already safe.
    sanitizeNodeTree(el);
    if (!ALLOWED_ELEMENT_SET.has(tag)) {
      el.replaceWith(extractChildren(el, el.ownerDocument));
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
  }
}

function extractChildren(parent: ParentNode, doc: Document): DocumentFragment {
  const frag = doc.createDocumentFragment();
  while (parent.firstChild) {
    frag.appendChild(parent.firstChild);
  }
  return frag;
}

export function isSafeUrl(raw: string, allowDataImage: boolean): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (!allowDataImage && trimmed.startsWith("#")) return true;
  if (
    allowDataImage &&
    /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]*$/i.test(trimmed)
  ) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    if (allowDataImage) {
      return parsed.protocol === "https:" || parsed.protocol === "http:";
    }
    return (
      parsed.protocol === "https:" ||
      parsed.protocol === "http:" ||
      parsed.protocol === "mailto:" ||
      parsed.protocol === "tel:"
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
