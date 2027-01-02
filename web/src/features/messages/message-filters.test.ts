import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { overviewMailUrl } from "@/features/overview/overview-mail";
import "@/i18n";
import { parseMailboxState } from "@/lib/url-state";
import { MessageFilters } from "./message-filters";
import { useMailSearch } from "./use-mail-search";

function FilterBar({ query }: { query: string }) {
  const filters = parseMailboxState(query);
  const onChange = vi.fn();
  const search = useMailSearch(filters.q, onChange);
  return createElement(MessageFilters, { filters, onChange, search });
}

function renderFilters(query: string) {
  return renderToStaticMarkup(createElement(FilterBar, { query }));
}

describe("收件箱筛选栏", () => {
  it("从总览打开请求类邮件，时间和分类分别可移除，跟进状态保持空白", () => {
    const href = overviewMailUrl("7d", { category: "action_required" });
    expect(href).toBe("/dashboard/messages?view=all&range=7d&category=action_required");
    const html = renderFilters(new URL(href, "https://example.com").search);
    expect(html).toContain('aria-label="移除筛选 · 最近 7 天"');
    expect(html).toContain('aria-label="移除筛选 · 分类 · 请求与提醒"');
    expect(html.match(/aria-label="移除筛选 · /g)).toHaveLength(2);
    expect(html).toMatch(/data-slot="count-badge"[^>]*>2<\/span>/);
  });

  it("每项有效条件只计数一次，保留可独立删除的分类和跟进标签，搜索词单独显示", () => {
    const html = renderFilters(
      "?view=all&range=7d&outcome=forward&q=alice&category=action_required&hasKeyInfo=amount&hasAttachments=1&readOnly=1&followUp=pending",
    );
    expect(html.match(/aria-label="移除筛选 · /g)).toHaveLength(7);
    expect(html).toMatch(/data-slot="count-badge"[^>]*>7<\/span>/);
    expect(html).toContain('aria-label="移除筛选 · 待跟进"');
    expect(html).toContain('aria-label="移除筛选 · 有附件"');
    expect(html).toContain('aria-label="移除筛选 · 分类 · 请求与提醒"');
    expect(html).toContain('value="alice"');
  });
});
