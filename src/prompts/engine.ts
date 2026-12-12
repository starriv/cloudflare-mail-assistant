export type TemplateScalar = string | number | boolean;
export interface TemplateRecord {
  readonly [name: string]: TemplateValue;
}
export type TemplateValue = TemplateScalar | readonly TemplateRecord[];

export class PromptTemplateError extends Error {
  override name = "PromptTemplateError";
}

const PARTIAL_RE = /\{\{\s*>\s*([\w.-]+)\s*\}\}/g;
// 只有单独占一行的控制标签才移除整行，行内标签两侧的换行原样保留。
const STANDALONE_RE = /^[ \t]*(\{\{[ \t]*[#/][^{}\r\n]*\}\})[ \t]*(?:\r?\n|$)/gm;
const TOKEN_RE = /\{\{[\s\S]*?\}\}|\{\{|\}\}/g;
const TAG_RE = /^\{\{\s*(?:#(each|if)\s+([\w.-]+)|\/(each|if)|([\w.-]+))\s*\}\}$/;

interface Block {
  kind: "if" | "each";
  key: string;
  children: Node[];
}

type Node = string | Block | { kind: "var"; key: string };

/** 先解析完整模板再代入数据。空列表也检查块结构，变量值中的双花括号永远只是文本。 */
export function renderTemplate(
  template: string,
  vars: TemplateRecord,
  partials: Record<string, string> = {},
): string {
  const expanded = expandPartials(template, partials, []);
  const nodes = parse(expanded.replace(STANDALONE_RE, "$1"));
  return render(nodes, [vars], true);
}

function expandPartials(source: string, partials: Record<string, string>, stack: string[]): string {
  return source.replace(PARTIAL_RE, (_m, name: string) => {
    const partial = partials[name];
    if (!Object.hasOwn(partials, name) || typeof partial !== "string") {
      throw new PromptTemplateError(`模板引用了不存在的子模板：${name}`);
    }
    if (stack.includes(name)) {
      throw new PromptTemplateError(`子模板存在循环引用：${[...stack, name].join(" -> ")}`);
    }
    return expandPartials(partial, partials, [...stack, name]);
  });
}

function parse(source: string): Node[] {
  const root: Node[] = [];
  const stack: Block[] = [];
  let cursor = 0;
  let nodes = root;
  for (const { 0: token, index } of source.matchAll(TOKEN_RE)) {
    if (index > cursor) nodes.push(source.slice(cursor, index));
    cursor = index + token.length;
    const [, open, key, close, name] = TAG_RE.exec(token) ?? [];
    if (name) {
      nodes.push({ kind: "var", key: name });
    } else if (key && (open === "if" || open === "each")) {
      const block: Block = { kind: open, key, children: [] };
      nodes.push(block);
      stack.push(block);
      nodes = block.children;
    } else if (close) {
      if (stack.pop()?.kind !== close) {
        throw new PromptTemplateError(`模板闭合标签不匹配：${token}`);
      }
      nodes = stack.at(-1)?.children ?? root;
    } else {
      throw new PromptTemplateError(`模板语法无效：${token}`);
    }
  }
  const unclosed = stack.at(-1);
  if (unclosed) {
    throw new PromptTemplateError(`模板块未闭合：{{#${unclosed.kind} ${unclosed.key}}}`);
  }
  if (cursor < source.length) root.push(source.slice(cursor));
  return root;
}

function render(nodes: Node[], scopes: TemplateRecord[], emit: boolean): string {
  let out = "";
  for (const node of nodes) {
    if (typeof node === "string") {
      if (emit) out += node;
      continue;
    }
    const { key } = node;
    const scope = scopes.find((vars) => Object.hasOwn(vars, key));
    if (!scope) throw new PromptTemplateError(`模板缺少必填变量：${key}`);
    const value = scope[key];
    if (node.kind === "if") {
      if (typeof value !== "boolean") {
        throw new PromptTemplateError(`模板条件变量 ${key} 必须是布尔值`);
      }
      // 条件不成立时仍检查分支内的变量，避免缺字段直到某个配置启用才暴露。
      out += render(node.children, scopes, emit && value);
    } else if (node.kind === "each") {
      if (!Array.isArray(value)) {
        throw new PromptTemplateError(`模板列表变量必须是数组：${key}`);
      }
      for (const item of value) {
        if (!item || typeof item !== "object" || Array.isArray(item)) {
          throw new PromptTemplateError(`模板列表元素必须是对象：${key}`);
        }
        out += render(node.children, [item, ...scopes], emit);
      }
    } else {
      if (typeof value !== "string" && typeof value !== "boolean" && !Number.isFinite(value)) {
        throw new PromptTemplateError(`模板变量 ${key} 必须是有效的字符串、数字或布尔值`);
      }
      if (emit) out += String(value);
    }
  }
  return out;
}
