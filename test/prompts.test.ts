import { describe, expect, it } from "vitest";
import {
  PROMPT_TEMPLATES,
  PromptTemplateError,
  renderRemoteImagesInstructions,
  renderRemoteImagesState,
  renderTemplate,
} from "../src/prompts";

describe("prompts 模板引擎与邮件提示词渲染", () => {
  it("正常渲染 remote-images/state 与 instructions 模板及子模板", () => {
    const state = renderRemoteImagesState({
      spf: "pass",
      dkim: "pass",
      dmarc: "pass",
      action: "forward",
      decisionSource: "ai",
      category: "transaction",
      importance: "normal",
      sender: "Billing <billing@example.com>",
      subject: "Your Invoice",
      summary: "账单通知",
      totalImages: 2,
      trackingPixelCount: 1,
      contentImageCount: 1,
      images: [
        {
          host: "cdn.example.com",
          path: "/logo.png",
          dimensions: "200x60",
          alt: "Logo",
          hasQuery: "否",
          count: 1,
        },
        {
          host: "track.example.com",
          path: "/pixel.gif",
          dimensions: "1x1",
          alt: "无",
          hasQuery: "是",
          count: 2,
        },
      ],
      bodyExcerpt: "感谢您的订阅。",
    });

    expect(state).toContain("鉴权：SPF=pass，DKIM=pass，DMARC=pass");
    expect(state).toContain("图片总数：2；疑似追踪像素（宽或高 <= 2px）：1；内容图片数：1");
    expect(state).toContain(
      "- 域名=cdn.example.com 路径=/logo.png 尺寸=200x60 描述=Logo 含查询参数=否 出现次数=1",
    );
    expect(state).toContain(
      "- 域名=track.example.com 路径=/pixel.gif 尺寸=1x1 描述=无 含查询参数=是 出现次数=2",
    );
    expect(state).toContain("感谢您的订阅。");

    const instructions = renderRemoteImagesInstructions();
    expect(instructions).toContain("show：");
    expect(instructions).toContain("block：");
    expect(PROMPT_TEMPLATES.partials["mail-auth"]).toContain("{{spf}}");
  });

  it("缺变量、未定义列表或不存在子模板时严格抛错", () => {
    expect(() => renderTemplate("你好 {{name}}", {})).toThrow(PromptTemplateError);
    expect(() => renderTemplate("你好 {{name}}", { name: undefined as unknown as string })).toThrow(
      PromptTemplateError,
    );
    expect(() => renderTemplate("{{> missing}}", {}, {})).toThrow(PromptTemplateError);
    expect(() => renderTemplate("{{#each items}}{{x}}{{/each}}", {})).toThrow(PromptTemplateError);
    expect(() =>
      renderTemplate("{{#each items}}{{missingField}}{{/each}}", {
        items: [{ ok: "1" }],
      }),
    ).toThrow(PromptTemplateError);
  });

  it("检测子模板循环引用与未闭合块", () => {
    expect(() => renderTemplate("{{> a}}", {}, { a: "{{> b}}", b: "{{> a}}" })).toThrow(
      PromptTemplateError,
    );
    expect(() => renderTemplate("{{#each items}}{{x}}", { items: [] })).toThrow(
      PromptTemplateError,
    );
    expect(() => renderTemplate("{{/each}}", {})).toThrow(PromptTemplateError);
  });

  it("拒绝非法模板语法但允许变量值自身包含双花括号", () => {
    expect(() => renderTemplate("{{foo bar}}", {})).toThrow(PromptTemplateError);
    expect(() => renderTemplate("{{#if ok}}yes{{/if}}", { ok: true })).toThrow(PromptTemplateError);
    expect(() => renderTemplate("你好 {{name", { name: "world" })).toThrow(PromptTemplateError);
    expect(() => renderTemplate("你好 }}", {})).toThrow(PromptTemplateError);

    expect(renderTemplate("正文：{{body}}", { body: "文本里有 {{evil}} 和 {{bad tag}}" })).toBe(
      "正文：文本里有 {{evil}} 和 {{bad tag}}",
    );
  });
});
