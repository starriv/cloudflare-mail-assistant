export type TemplateScalar = string | number | boolean;
export type TemplateRecord = Record<string, TemplateScalar>;
export type TemplateValue = TemplateScalar | readonly TemplateRecord[];

export class PromptTemplateError extends Error {
  override name = "PromptTemplateError";
}

const PARTIAL_RE = /\{\{>\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;
const EACH_OPEN_RE = /\{\{#each\s+([a-zA-Z0-9_.-]+)\s*\}\}/g;
const EACH_CLOSE_TAG = "{{/each}}";
const TOKEN_RE = /\{\{[\s\S]*?\}\}|\{\{|\}\}/g;
const VALID_VAR_RE = /^\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}$/;

/**
 * 严格模板渲染器（零 eval / new Function，兼容 Cloudflare Workers）。
 * 支持：
 * - `{{> partialName}}` 复用子模板展开（检测缺失与循环引用）
 * - `{{#each list}}...{{/each}}` 列表循环块
 * - `{{varName}}` 标量替换（缺变量、null 或 undefined 直接抛 PromptTemplateError）
 */
export function renderTemplate(
  template: string,
  vars: Record<string, TemplateValue>,
  partials: Record<string, string> = {},
): string {
  const expanded = expandPartials(template, partials, []);
  return renderBlock(expanded, vars, null);
}

function expandPartials(source: string, partials: Record<string, string>, stack: string[]): string {
  return source.replace(PARTIAL_RE, (_m, name: string) => {
    if (!Object.hasOwn(partials, name)) {
      throw new PromptTemplateError(`模板引用了不存在的子模板：${name}`);
    }
    if (stack.includes(name)) {
      throw new PromptTemplateError(`子模板存在循环引用：${[...stack, name].join(" -> ")}`);
    }
    const partialSource = partials[name];
    if (partialSource === undefined) {
      throw new PromptTemplateError(`子模板内容为空：${name}`);
    }
    return expandPartials(partialSource, partials, [...stack, name]);
  });
}

function renderBlock(
  source: string,
  outerVars: Record<string, TemplateValue>,
  itemVars: TemplateRecord | null,
): string {
  let out = "";
  let cursor = 0;

  while (cursor < source.length) {
    EACH_OPEN_RE.lastIndex = cursor;
    const openMatch = EACH_OPEN_RE.exec(source);
    const closeIdx = source.indexOf(EACH_CLOSE_TAG, cursor);

    if (closeIdx !== -1 && (!openMatch || closeIdx < openMatch.index)) {
      throw new PromptTemplateError("模板中存在多余的 {{/each}} 闭合标签");
    }

    if (!openMatch) {
      out += substituteVars(source.slice(cursor), outerVars, itemVars);
      break;
    }

    out += substituteVars(source.slice(cursor, openMatch.index), outerVars, itemVars);

    const listKey = openMatch[1];
    if (!listKey) {
      throw new PromptTemplateError("{{#each}} 缺少列表变量名");
    }

    let bodyStart = openMatch.index + openMatch[0].length;
    const multiline = source.startsWith("\r\n", bodyStart) || source.startsWith("\n", bodyStart);
    if (source.startsWith("\r\n", bodyStart)) {
      bodyStart += 2;
    } else if (source.startsWith("\n", bodyStart)) {
      bodyStart += 1;
    }

    const closeStart = source.indexOf(EACH_CLOSE_TAG, bodyStart);
    if (closeStart === -1) {
      throw new PromptTemplateError(`{{#each ${listKey}}} 缺少匹配的 {{/each}}`);
    }

    const nestedOpen = source.slice(bodyStart, closeStart).search(/\{\{#each\b/);
    if (nestedOpen !== -1) {
      throw new PromptTemplateError("暂不支持嵌套 {{#each}} 块");
    }

    const listVal = Object.hasOwn(outerVars, listKey) ? outerVars[listKey] : undefined;
    if (!Array.isArray(listVal)) {
      throw new PromptTemplateError(`模板列表变量缺失或不是数组：${listKey}`);
    }

    const blockBody = source.slice(bodyStart, closeStart);
    for (const item of listVal) {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        throw new PromptTemplateError(`模板列表元素必须是对象：${listKey}`);
      }
      out += substituteVars(blockBody, outerVars, item as TemplateRecord);
    }

    cursor = closeStart + EACH_CLOSE_TAG.length;
    if (multiline) {
      if (source.startsWith("\r\n", cursor)) {
        cursor += 2;
      } else if (source.startsWith("\n", cursor)) {
        cursor += 1;
      }
    }
  }

  return out;
}

function substituteVars(
  source: string,
  outerVars: Record<string, TemplateValue>,
  itemVars: TemplateRecord | null,
): string {
  return source.replace(TOKEN_RE, (token: string) => {
    const validMatch = VALID_VAR_RE.exec(token);
    const key = validMatch?.[1];
    if (!key) {
      throw new PromptTemplateError(`模板语法无效：${token}`);
    }

    let val: unknown;
    if (itemVars && Object.hasOwn(itemVars, key)) {
      val = itemVars[key];
    } else if (Object.hasOwn(outerVars, key)) {
      val = outerVars[key];
    } else {
      throw new PromptTemplateError(`模板缺少必填变量：${key}`);
    }

    if (
      val === undefined ||
      val === null ||
      (typeof val !== "string" && typeof val !== "number" && typeof val !== "boolean")
    ) {
      throw new PromptTemplateError(`模板变量 ${key} 必须是有效的字符串、数字或布尔值`);
    }
    return String(val);
  });
}
