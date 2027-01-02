import type { V1MessageSummaryDto } from "@server/api/dto";
import { type ComponentProps, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SentTable } from "@/features/sent/sent-table";
import { MessageTable } from "./message-table";
import type { MailTableSelection } from "./use-mail-selection";

const mail: V1MessageSummaryDto = {
  id: "1",
  syncSeq: 1,
  threadId: "1",
  direction: "inbound",
  receivedAt: "2026-12-20T10:00:00Z",
  updatedAt: "2026-12-20T10:00:00Z",
  fromAddress: "a@example.com",
  fromName: null,
  toAddress: "b@example.com",
  subject: "周报",
  snippet: null,
  summary: null,
  keyInfo: {},
  category: null,
  importance: null,
  confidence: null,
  action: "inbox",
  path: "user",
  escalated: false,
  dmarc: "pass",
  hasRaw: false,
  hasAttachments: false,
  followUp: "none",
  isRead: true,
  isStarred: true,
  archivedAt: null,
  snoozedUntil: null,
};

function makeSelection(isMobile: boolean, selecting: boolean): MailTableSelection {
  return {
    isMobile,
    selecting,
    checkedIds: new Set(),
    pending: false,
    onToggleSelection: vi.fn(),
    onToggleCheck: vi.fn(),
    onToggleAll: vi.fn(),
    onDeleteOne: vi.fn(),
  };
}

describe.each(["inbound", "outbound"] as const)("%s 邮件列表", (direction) => {
  function render(isMobile: boolean, selecting: boolean) {
    const selection = makeSelection(isMobile, selecting);
    const props = {
      selection,
      items: [{ ...mail, direction }],
      keyword: "",
      hasMore: false,
      onOpen: vi.fn(),
      onToggleStar: vi.fn(),
    };
    return renderToStaticMarkup(
      direction === "inbound"
        ? createElement(MessageTable, {
            ...props,
            filters: { view: "inbox", q: "", category: "", outcome: "" },
            onFollowUp: vi.fn(),
            onCategory: vi.fn(),
            onCopyValue: vi.fn(),
          })
        : createElement(SentTable, props),
    );
  }

  it("手机默认仅提供行菜单并保留星标状态", () => {
    const html = render(true, false);
    expect(html).not.toContain('role="checkbox"');
    expect(html).toContain('aria-label="更多操作 · 周报"');
    expect(html).toContain('aria-label="已标星"');
    expect(html).not.toContain('aria-label="删除邮件: 周报"');
  });

  it.each([true, false])("进入选择时显示全选和行复选框，收起单封操作 (mobile=%s)", (mobile) => {
    const html = render(mobile, true);
    expect(html.match(/role="checkbox"/g)).toHaveLength(2);
    expect(html).toContain(">取消</button>");
    expect(html).not.toContain('aria-label="更多操作 · 周报"');
    expect(html).not.toContain('aria-label="取消星标 · 周报"');
    expect(html).not.toContain('aria-label="删除邮件: 周报"');
  });

  it("桌面默认显示选择入口、星标和删除，隐藏全选和行复选框", () => {
    const html = render(false, false);
    expect(html).not.toContain('role="checkbox"');
    expect(html).toContain(">选择</button>");
    expect(html).toContain('aria-label="取消星标 · 周报"');
    expect(html).toContain('aria-label="删除邮件: 周报"');
    expect(html).not.toContain('aria-label="更多操作 · 周报"');
  });
});

describe.each([true, false])("收件分类与处理方式 (mobile=%s)", (isMobile) => {
  type Filters = ComponentProps<typeof MessageTable>["filters"];
  function render(
    view: Filters["view"],
    action: V1MessageSummaryDto["action"],
    outcome: Filters["outcome"] = "",
    overrides: Partial<V1MessageSummaryDto> = {},
  ) {
    return renderToStaticMarkup(
      createElement(MessageTable, {
        items: [{ ...mail, action, category: "action_required", ...overrides }],
        filters: { view, category: "", outcome, q: "" },
        hasMore: false,
        selection: makeSelection(isMobile, false),
        onFollowUp: vi.fn(),
        onCategory: vi.fn(),
        onOpen: vi.fn(),
        onToggleStar: vi.fn(),
        onCopyValue: vi.fn(),
      }),
    );
  }
  it("保留发件地址和未读语义，仅在桌面显示发件人头像", () => {
    const html = render("focus", "forward", "", { fromName: "Alex Chen", isRead: false });
    expect(html).toContain("Alex Chen");
    expect(html).toContain(mail.fromAddress);
    expect(html).toContain('aria-label="未读 · 周报"');
    expect(html.includes('data-slot="avatar"')).toBe(!isMobile);
    expect(html).not.toContain("<img");
  });

  it("保留验证码的复制操作和分类筛选", () => {
    const html = render("focus", "forward", "", {
      category: "verification",
      keyInfo: { verificationCode: "123456" },
    });
    expect(html).toContain('aria-label="复制 验证码 123456"');
    expect(html).toContain('aria-label="只看「验证码」"');
    expect(html.match(/>验证码</g)).toHaveLength(isMobile ? 2 : 1);
  });

  it("跟进状态只影响跟进按钮，始终保留分类入口", () => {
    const pending = render("all", "forward", "", { followUp: "pending" });
    const done = render("all", "forward", "", { followUp: "done" });
    for (const html of [pending, done]) {
      expect(html).toContain('aria-label="只看「请求与提醒」"');
      expect(html).not.toContain("待处理");
    }
    expect(pending).toContain('aria-label="跟进状态 · 待跟进 · 周报"');
    expect(done).toContain('aria-label="跟进状态 · 已完成 · 周报"');
    expect(render("all", "forward")).toContain('aria-label="标为待跟进 · 周报"');
  });

  it("仅在有效期内显示稍后处理时间，归档或拦截时隐藏", () => {
    const future = { snoozedUntil: "2099-03-01T12:00:00Z" };
    expect(render("all", "forward", "", future)).toContain("延后至");
    expect(render("all", "quarantine", "", future)).not.toContain("延后至");
    expect(render("all", "inbox", "", { ...future, archivedAt: mail.receivedAt })).not.toContain(
      "延后至",
    );
    expect(render("all", "inbox", "", { snoozedUntil: "2001-01-01T12:00:00Z" })).not.toContain(
      "延后至",
    );
  });

  it("复核状态不占用额外一行，仍显示验证失败提醒", () => {
    const reviewed = render("focus", "forward", "", { escalated: true });
    expect(reviewed).toBe(render("focus", "forward"));
    const failed = render("focus", "forward", "", { escalated: true, dmarc: "fail" });
    expect(failed).toContain("DMARC 验证未通过");
    expect(failed).not.toContain("已复核");
  });
  it("在处理方式固定的视图中保留分类筛选并省略重复结果", () => {
    const focus = render("focus", "forward");
    expect(focus).toContain('aria-label="只看「请求与提醒」"');
    expect(focus).not.toContain("重点邮件");
    expect(focus).not.toContain("处理方式");
    expect(render("inbox", "inbox")).not.toContain("普通收件");
    expect(render("quarantine", "quarantine")).not.toContain("已拦截");
    expect(render("all", "forward", "forward")).not.toContain("重点邮件");
  });
  it("混合视图即使仅加载一封邮件也保留处理结果", () => {
    for (const view of ["all", "starred", "archived", "snoozed"] as const) {
      expect(render(view, "forward")).toContain("重点邮件");
      expect(render(view, "quarantine")).toContain("已拦截");
    }
  });
  it("实际处理方式与视图不符时仍显示结果", () => {
    expect(render("focus", "quarantine")).toContain("已拦截");
  });
});
