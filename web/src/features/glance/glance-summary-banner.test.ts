import type { GlanceReport } from "@server/api/contract";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { formatGlanceRange } from "./format-range";
import { GlanceSummaryBanner } from "./glance-summary-banner";

const empty: GlanceReport = {
  overview: "  ",
  importantItems: [],
  normalItems: [],
  lowPriorityGroups: [],
};

describe("速览展示", () => {
  it("没有可展示的内容时不渲染空白栏", () => {
    expect(renderToStaticMarkup(createElement(GlanceSummaryBanner, { report: empty }))).toBe("");
  });
  it("邮件状态变化后保留现有分组入口，隐藏过时的摘要区域", () => {
    const report: GlanceReport = {
      ...empty,
      lowPriorityGroups: [
        {
          category: "newsletter",
          label: "news",
          summary: "news",
          count: 2,
          messageIds: ["a", "b"],
        },
      ],
    };
    const html = renderToStaticMarkup(createElement(GlanceSummaryBanner, { report }));
    expect(html).not.toContain("<p ");
    expect(html).toContain("可略过 · 2");
    expect(html).not.toContain("<button");
    const withNavigation = renderToStaticMarkup(
      createElement(GlanceSummaryBanner, { report, onJumpSection: () => {} }),
    );
    expect(withNavigation.match(/<button\b/g)).toHaveLength(1);
    expect(withNavigation).toContain("可略过 · 2");
  });
  it("整天和自定义小时范围都显示正确的时间单位", () => {
    expect(formatGlanceRange(24, i18n.t)).toBe("最近 24 小时");
    expect(formatGlanceRange(72, i18n.t)).toBe("最近 3 天");
    expect(formatGlanceRange(73, i18n.t)).toBe("最近 73 小时");
  });
});
