import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isSafeUrl, sanitizeNodeTree } from "./safe-html";

const XHTML_NS = "http://www.w3.org/1999/xhtml";
const SVG_NS = "http://www.w3.org/2000/svg";

const FAKE_NODE = {
  TEXT_NODE: 3,
  ELEMENT_NODE: 1,
  COMMENT_NODE: 8,
};

interface FakeAttr {
  name: string;
  value: string;
}

class FakeNode {
  parentNode: FakeContainer | null = null;
  readonly ownerDocument: FakeDocument;

  constructor(
    readonly nodeType: number,
    ownerDocument: FakeDocument,
  ) {
    this.ownerDocument = ownerDocument;
  }

  remove(): void {
    this.parentNode?.removeChild(this);
  }

  replaceWith(...nodes: FakeNode[]): void {
    const parent = this.parentNode;
    if (!parent) return;
    const expanded: FakeNode[] = [];
    for (const node of nodes) {
      if (node instanceof FakeFragment) {
        expanded.push(...node.takeChildren());
      } else {
        expanded.push(node);
      }
    }
    parent.replaceChildNode(this, expanded);
  }
}

class FakeText extends FakeNode {
  constructor(
    readonly data: string,
    ownerDocument: FakeDocument,
  ) {
    super(FAKE_NODE.TEXT_NODE, ownerDocument);
  }
}

class FakeComment extends FakeNode {
  constructor(
    readonly data: string,
    ownerDocument: FakeDocument,
  ) {
    super(FAKE_NODE.COMMENT_NODE, ownerDocument);
  }
}

class FakeContainer extends FakeNode {
  readonly _children: FakeNode[] = [];

  get childNodes(): FakeNode[] {
    return this._children;
  }

  get firstChild(): FakeNode | null {
    return this._children[0] ?? null;
  }

  appendChild(node: FakeNode): FakeNode {
    if (node instanceof FakeFragment) {
      for (const child of node.takeChildren()) {
        this.appendChild(child);
      }
      return node;
    }
    node.remove();
    node.parentNode = this;
    this._children.push(node);
    return node;
  }

  removeChild(node: FakeNode): void {
    const idx = this._children.indexOf(node);
    if (idx !== -1) {
      this._children.splice(idx, 1);
      node.parentNode = null;
    }
  }

  replaceChildNode(target: FakeNode, replacements: FakeNode[]): void {
    const idx = this._children.indexOf(target);
    if (idx === -1) return;
    target.parentNode = null;
    for (const r of replacements) {
      r.remove();
      r.parentNode = this;
    }
    this._children.splice(idx, 1, ...replacements);
  }
}

class FakeFragment extends FakeContainer {
  constructor(ownerDocument: FakeDocument) {
    super(11, ownerDocument);
  }

  takeChildren(): FakeNode[] {
    const taken = [...this._children];
    for (const child of taken) {
      child.parentNode = null;
    }
    this._children.length = 0;
    return taken;
  }
}

class FakeElement extends FakeContainer {
  readonly localName: string;
  readonly namespaceURI: string;
  readonly attributes: FakeAttr[];

  constructor(
    tag: string,
    ownerDocument: FakeDocument,
    attrs: Record<string, string> = {},
    namespaceURI = XHTML_NS,
    children: FakeNode[] = [],
  ) {
    super(FAKE_NODE.ELEMENT_NODE, ownerDocument);
    this.localName = tag;
    this.namespaceURI = namespaceURI;
    this.attributes = Object.entries(attrs).map(([name, value]) => ({ name, value }));
    for (const child of children) {
      this.appendChild(child);
    }
  }

  removeAttribute(name: string): void {
    const idx = this.attributes.findIndex((a) => a.name === name);
    if (idx !== -1) this.attributes.splice(idx, 1);
  }
}

class FakeDocument {
  fragmentCount = 0;

  createDocumentFragment(): DocumentFragment {
    this.fragmentCount++;
    return new FakeFragment(this) as unknown as DocumentFragment;
  }

  el(
    tag: string,
    attrs: Record<string, string> = {},
    children: FakeNode[] = [],
    namespaceURI = XHTML_NS,
  ): FakeElement {
    return new FakeElement(tag, this, attrs, namespaceURI, children);
  }

  text(data: string): FakeText {
    return new FakeText(data, this);
  }

  comment(data: string): FakeComment {
    return new FakeComment(data, this);
  }
}

function serializeNodes(nodes: FakeNode[]): string {
  return nodes
    .map((node) => {
      if (node instanceof FakeText) return node.data;
      if (node instanceof FakeElement) {
        const attrs = node.attributes.map((a) => ` ${a.name}="${a.value}"`).join("");
        return `<${node.localName}${attrs}>${serializeNodes(node._children)}</${node.localName}>`;
      }
      return "";
    })
    .join("");
}

describe("isSafeUrl", () => {
  it("允许安全的 href 协议与页内锚点", () => {
    expect(isSafeUrl("https://example.com/path", false)).toBe(true);
    expect(isSafeUrl("http://example.com", false)).toBe(true);
    expect(isSafeUrl("mailto:user@example.com", false)).toBe(true);
    expect(isSafeUrl("tel:+1-555-0100", false)).toBe(true);
    expect(isSafeUrl("#section-1", false)).toBe(true);
  });

  it("允许安全的 img src 协议与合法 base64 位图", () => {
    expect(isSafeUrl("https://cdn.example.com/a.png", true)).toBe(true);
    expect(isSafeUrl("http://cdn.example.com/a.jpg", true)).toBe(true);
    expect(isSafeUrl("data:image/png;base64,iVBORw0KGgo=", true)).toBe(true);
    expect(isSafeUrl("data:image/jpeg;base64,/9j/4AAQ==", true)).toBe(true);
    expect(isSafeUrl("data:image/webp;base64,UklGRg==", true)).toBe(true);
  });

  it("拒绝相对路径、协议相对路径与危险或错位协议", () => {
    expect(isSafeUrl("/api/v1/messages", false)).toBe(false);
    expect(isSafeUrl("/api/v1/messages", true)).toBe(false);
    expect(isSafeUrl("../secret", false)).toBe(false);
    expect(isSafeUrl("//evil.example/pixel.gif", true)).toBe(false);
    expect(isSafeUrl("javascript:alert(1)", false)).toBe(false);
    expect(isSafeUrl("vbscript:msgbox(1)", false)).toBe(false);
    expect(isSafeUrl("data:text/html,<script>alert(1)</script>", false)).toBe(false);
    expect(isSafeUrl("data:image/svg+xml;base64,PHN2Zz4=", true)).toBe(false);
    expect(isSafeUrl("data:image/png;base64,not!valid", true)).toBe(false);
    expect(isSafeUrl("#anchor", true)).toBe(false);
    expect(isSafeUrl("mailto:user@example.com", true)).toBe(false);
    expect(isSafeUrl("tel:+15550100", true)).toBe(false);
    expect(isSafeUrl("   ", false)).toBe(false);
  });
});

describe("sanitizeNodeTree", () => {
  beforeEach(() => {
    vi.stubGlobal("Node", FAKE_NODE);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("拆解未知包裹元素并保留安全的子元素与文本", () => {
    const doc = new FakeDocument();
    const root = doc.el("body", {}, [
      doc.el("section", { class: "wrapper" }, [
        doc.el("mj-section", {}, [
          doc.el("center", {}, [doc.el("font", { face: "Arial", size: "3" }, [doc.text("Hello")])]),
          doc.el("p", {}, [doc.text("World")]),
        ]),
      ]),
    ]);

    sanitizeNodeTree(root as unknown as ParentNode);

    expect(serializeNodes(root._children)).toBe(
      '<center><font face="Arial" size="3">Hello</font></center><p>World</p>',
    );
    expect(doc.fragmentCount).toBe(2);
  });

  it("在拆解未知容器前先清理内部恶意节点与属性", () => {
    const doc = new FakeDocument();
    const root = doc.el("body", {}, [
      doc.el("custom-card", { onclick: "evil()" }, [
        doc.el("script", {}, [doc.text("alert(1)")]),
        doc.el("p", { onclick: "steal()", class: "x" }, [doc.text("safe")]),
      ]),
    ]);

    sanitizeNodeTree(root as unknown as ParentNode);

    expect(serializeNodes(root._children)).toBe("<p>safe</p>");
  });

  it("连同子内容一起移除高危、媒体、表单及原始文本块标签", () => {
    const doc = new FakeDocument();
    const dropped = [
      "script",
      "style",
      "svg",
      "math",
      "xmp",
      "plaintext",
      "datalist",
      "option",
      "optgroup",
      "audio",
      "video",
      "canvas",
      "xml",
    ];
    const root = doc.el("body", {}, [
      ...dropped.map((tag) => doc.el(tag, {}, [doc.text(`hidden-${tag}`)])),
      doc.comment("ignore me"),
      doc.el("p", {}, [doc.text("visible")]),
    ]);

    sanitizeNodeTree(root as unknown as ParentNode);

    expect(serializeNodes(root._children)).toBe("<p>visible</p>");
  });

  it("丢弃非 XHTML 命名空间元素，即使标签名在白名单中", () => {
    const doc = new FakeDocument();
    const root = doc.el("body", {}, [
      doc.el("a", { href: "https://evil.example" }, [doc.text("svg-link")], SVG_NS),
      doc.el("a", { href: "https://good.example" }, [doc.text("html-link")]),
    ]);

    sanitizeNodeTree(root as unknown as ParentNode);

    expect(serializeNodes(root._children)).toBe('<a href="https://good.example">html-link</a>');
  });

  it("剥离 style/class/bgcolor/color/事件及不安全 URL，保留允许属性", () => {
    const doc = new FakeDocument();
    const root = doc.el("body", {}, [
      doc.el(
        "table",
        {
          width: "100%",
          cellpadding: "4",
          bgcolor: "#ffffff",
          style: "color:#000",
          class: "mail-table",
        },
        [
          doc.el("tr", {}, [
            doc.el("td", { colspan: "2", valign: "top", bgcolor: "#000000" }, [
              doc.el("font", { color: "#ff0000", face: "sans-serif", size: "2" }, [
                doc.el("a", { href: "/api/v1/internal", onclick: "bad()" }, [doc.text("bad")]),
                doc.el("a", { href: "https://example.com" }, [doc.text("ok")]),
                doc.el("img", { src: "/api/v1/secret", alt: "bad-img" }),
                doc.el("img", {
                  src: "https://cdn.example.com/pic.png",
                  alt: "good-img",
                  width: "40",
                }),
              ]),
            ]),
          ]),
        ],
      ),
    ]);

    sanitizeNodeTree(root as unknown as ParentNode);

    expect(serializeNodes(root._children)).toBe(
      '<table width="100%" cellpadding="4"><tr><td colspan="2" valign="top">' +
        '<font face="sans-serif" size="2">' +
        "<a>bad</a>" +
        '<a href="https://example.com">ok</a>' +
        '<img alt="bad-img"></img>' +
        '<img src="https://cdn.example.com/pic.png" alt="good-img" width="40"></img>' +
        "</font></td></tr></table>",
    );
  });

  it("使用 DocumentFragment 拆解大量子节点而不会栈溢出", () => {
    const doc = new FakeDocument();
    const replaceWithSpy = vi.spyOn(FakeNode.prototype, "replaceWith");
    const children = Array.from({ length: 1500 }, (_, i) => doc.text(`t${i}`));
    const wrapper = doc.el("custom-wrap", {}, children);
    const root = doc.el("body", {}, [wrapper]);

    sanitizeNodeTree(root as unknown as ParentNode);

    expect(root._children).toHaveLength(1500);
    expect(replaceWithSpy).toHaveBeenCalledTimes(1);
    expect(replaceWithSpy.mock.calls[0]?.[0]).toBeInstanceOf(FakeFragment);
  });
});
