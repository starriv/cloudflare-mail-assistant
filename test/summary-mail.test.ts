import { describe, expect, it } from "vitest";
import type { ParsedMail } from "../src/domain/types";
import { renderSummaryMail } from "../src/render/summary-mail";
import { FONT_MONO, FONT_SANS } from "../src/render/ui/tokens";
import { classification, signals, testConfig } from "./helpers";

const mail: ParsedMail = {
  messageId: null,
  from: { name: "Example Billing", address: "billing@example.com" },
  to: [],
  subject: "Your <b>invoice</b>",
  date: null,
  text: "",
  otp: null,
  headers: [],
  attachments: [],
};

function render(overrides: Parameters<typeof classification>[0] = {}, s = signals()) {
  return renderSummaryMail({
    mail,
    classification: classification(overrides),
    signals: s,
    envelopeTo: "me@mydomain.com",
    receivedAt: new Date("2026-11-30T09:27:00Z"),
    config: testConfig(),
  });
}

describe("renderSummaryMail 卡片布局", () => {
  it("字体栈不含双引号，否则会截断 style 属性", () => {
    expect(FONT_SANS).not.toContain('"');
    expect(FONT_MONO).not.toContain('"');
  });

  it("转义主题，并把摘要放进收件箱预览文字", () => {
    const { html } = render({ summary: "账单 12 月 10 日到期" });
    expect(html).not.toContain("<b>invoice</b>");
    expect(html).toContain("Your &lt;b&gt;invoice&lt;/b&gt;");
    expect(html).toMatch(/display:none[^>]*>账单 12 月 10 日到期</);
  });

  it("有关键信息时显示事实格，没有时不显示", () => {
    expect(render({ keyInfo: { amount: "USD 42.00" } }).html).toContain("关键信息");
    expect(render().html).not.toContain("关键信息");
  });

  it("验证码放进大号面板，不重复出现在事实格", () => {
    const { html } = render({ category: "verification", keyInfo: { verificationCode: "482913" } });
    expect(html).toContain("letter-spacing:6px");
    expect(html).not.toContain("关键信息");
  });

  it("DMARC 未通过时给出警告，鉴权状态带文字", () => {
    const { html } = render(
      {},
      signals({
        auth: { spf: "softfail", dkim: "none", dmarc: "fail", authservId: "mx.cloudflare.net" },
      }),
    );
    expect(html).toContain("未通过 DMARC 校验");
    expect(html).toContain("DMARC 失败");
  });

  it("显示分拣过程", () => {
    const { html } = render({
      trace: { resolvedBy: "clairic+llm", escalation: "x", steps: [] },
    });
    expect(html).toContain("Clairic 初判，通用模型复核");
  });

  it("暗色覆盖写在 prefers-color-scheme 中", () => {
    expect(render().html).toContain("@media (prefers-color-scheme:dark)");
  });
});
