import { describe, expect, it } from "vitest";
import {
  hasActiveFilters,
  hasActiveMailboxFilters,
  pageOf,
  parseMailboxState,
  parseViewState,
  serializeMailboxState,
  serializeViewState,
} from "./url-state";

describe("URL 状态", () => {
  it("非法值回落到默认值", () => {
    expect(parseViewState("?range=99d&action=nope&category=spam&escalated=yes")).toEqual({
      range: "7d",
      q: "",
      action: "",
      category: "spam",
      escalated: false,
      id: "",
    });
  });

  it("序列化省略默认值，往返一致", () => {
    const s = parseViewState("?range=30d&q=%E5%8F%91%E7%A5%A8&action=digest&escalated=1&id=abc");
    expect(serializeViewState(s)).toBe(
      "?range=30d&q=%E5%8F%91%E7%A5%A8&action=digest&escalated=1&id=abc",
    );
    expect(serializeViewState(parseViewState(""))).toBe("");
  });

  it("判断是否有筛选", () => {
    expect(hasActiveFilters(parseViewState("?range=1d"))).toBe(false);
    expect(hasActiveFilters(parseViewState("?escalated=1"))).toBe(true);
  });

  it("解析独立页面路由", () => {
    expect(pageOf("/dashboard/")).toBe("overview");
    expect(pageOf("/dashboard/messages")).toBe("messages");
    expect(pageOf("/dashboard/messages/")).toBe("messages");
    expect(pageOf("/dashboard/rules")).toBe("rules");
    expect(pageOf("/dashboard/settings")).toBe("settings");
  });

  it("解析与序列化 AI 邮箱视图参数并兼容旧版 action 跳转", () => {
    expect(parseMailboxState("?action=quarantine&unreadOnly=1")).toEqual({
      view: "quarantine",
      q: "",
      category: "",
      hasKeyInfo: "",
      unreadOnly: true,
      id: "",
    });
    const s = parseMailboxState("?view=snoozed&hasKeyInfo=verificationCode&q=otp&id=m1");
    expect(hasActiveMailboxFilters(s)).toBe(true);
    expect(serializeMailboxState(s)).toBe("?view=snoozed&q=otp&hasKeyInfo=verificationCode&id=m1");
  });
});
