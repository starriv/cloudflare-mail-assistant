import { describe, expect, it } from "vitest";
import {
  EMPTY_MAILBOX_FILTERS,
  hasActiveFilters,
  hasActiveMailboxFilters,
  hasActiveOutboxFilters,
  pageOf,
  parseMailboxState,
  parseOutboxState,
  parseViewState,
  serializeMailboxState,
  serializeOutboxState,
  serializeViewState,
} from "./url-state";

describe("URL 状态", () => {
  it("非法值回落到默认值", () => {
    expect(parseViewState("?range=constructor").range).toBe("7d");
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
    const s = parseViewState("?range=30d&q=%E5%8F%91%E7%A5%A8&action=inbox&escalated=1&id=abc");
    expect(serializeViewState(s)).toBe(
      "?range=30d&q=%E5%8F%91%E7%A5%A8&action=inbox&escalated=1&id=abc",
    );
    expect(serializeViewState(parseViewState(""))).toBe("");
  });

  it("判断是否有筛选", () => {
    expect(hasActiveFilters(parseViewState("?range=1d"))).toBe(false);
    expect(hasActiveFilters(parseViewState("?escalated=1"))).toBe(true);
  });

  it("解析独立页面路由（含 AI 速览、收件箱与发件箱分离）", () => {
    expect(pageOf("/dashboard/")).toBe("overview");
    expect(pageOf("/dashboard/glance")).toBe("glance");
    expect(pageOf("/dashboard/messages")).toBe("messages");
    expect(pageOf("/dashboard/messages/")).toBe("messages");
    expect(pageOf("/dashboard/sent")).toBe("sent");
    expect(pageOf("/dashboard/sent/")).toBe("sent");
    expect(pageOf("/dashboard/rules")).toBe("rules");
    expect(pageOf("/dashboard/settings")).toBe("settings");
  });

  it("解析与序列化收件箱视图参数并排除 sent 视图", () => {
    expect(parseMailboxState("?action=quarantine&unreadOnly=1")).toEqual({
      view: "quarantine",
      range: "",
      outcome: "",
      q: "",
      category: "",
      hasKeyInfo: "",
      hasAttachments: false,
      readStatus: "unread",
      followUp: "",
      id: "",
    });
    expect(parseMailboxState("?view=sent").view).toBe("focus");
    for (const view of ["all", "focus", "inbox", "quarantine"] as const) {
      const state = { ...parseMailboxState(""), view };
      expect(parseMailboxState(serializeMailboxState(state)).view).toBe(view);
    }
    const scoped = parseMailboxState("?view=all&range=1d&outcome=forward");
    expect(hasActiveMailboxFilters(scoped)).toBe(true);
    expect(serializeMailboxState(scoped)).toBe("?view=all&range=1d&outcome=forward");
    expect(serializeMailboxState({ ...scoped, view: "inbox" })).toBe("?view=inbox&range=1d");
    expect(hasActiveMailboxFilters(parseMailboxState("?range=no&outcome=bad"))).toBe(false);
    const filtered = parseMailboxState("?category=unclassified&hasAttachments=1");
    expect(hasActiveMailboxFilters(filtered)).toBe(true);
    expect(serializeMailboxState(filtered)).toBe("?category=unclassified&hasAttachments=1");
    expect(hasActiveMailboxFilters(parseMailboxState("?category=bogus&hasAttachments=0"))).toBe(
      false,
    );
    const s = parseMailboxState("?view=snoozed&hasKeyInfo=verificationCode&q=otp&id=m1");
    expect(hasActiveMailboxFilters(s)).toBe(true);
    expect(serializeMailboxState(s)).toBe("?view=snoozed&q=otp&hasKeyInfo=verificationCode&id=m1");
  });

  it("已读和未读互斥，保留原有的未读链接和时段", () => {
    for (const status of ["read", "unread"] as const) {
      const url = `?view=all&range=7d&${status}Only=1`;
      const state = parseMailboxState(url);
      expect(state.readStatus).toBe(status);
      expect(serializeMailboxState(state)).toBe(url);
      expect(hasActiveMailboxFilters(parseMailboxState(`?${status}Only=1`))).toBe(true);
    }
    expect(serializeMailboxState(parseMailboxState("?readOnly=1&unreadOnly=1"))).toBe(
      "?unreadOnly=1",
    );
    expect(hasActiveMailboxFilters(parseMailboxState("?readOnly=0&unreadOnly=0"))).toBe(false);
  });

  it("旧请求类链接只筛选内容分类，跟进状态可独立切换或移除", () => {
    const category = "?view=all&range=7d&category=action_required";
    const original = parseMailboxState(category);
    expect(original).toMatchObject({ category: "action_required", followUp: "" });
    expect(serializeMailboxState(original)).toBe(category);
    for (const followUp of ["pending", "done", "none"] as const) {
      const url = `${category}&readOnly=1&followUp=${followUp}`;
      const state = parseMailboxState(url);
      expect(state).toMatchObject({ category: "action_required", followUp, readStatus: "read" });
      expect(serializeMailboxState(state)).toBe(url);
      expect(serializeMailboxState({ ...state, followUp: "" })).toBe(`${category}&readOnly=1`);
      expect(hasActiveMailboxFilters(parseMailboxState(`?followUp=${followUp}`))).toBe(true);
    }
    expect(serializeMailboxState(parseMailboxState("?followUp=done&followUp=pending"))).toBe(
      "?followUp=done",
    );
    expect(hasActiveMailboxFilters(parseMailboxState("?followUp=invalid"))).toBe(false);
  });

  it("重置筛选时清除跟进等全部条件，保留收件视图和搜索词", () => {
    const state = parseMailboxState(
      "?view=all&range=1d&outcome=forward&q=alice&category=action_required&hasAttachments=1&hasKeyInfo=verificationCode&unreadOnly=1&followUp=pending",
    );
    const cleared = { ...state, ...EMPTY_MAILBOX_FILTERS };
    expect(serializeMailboxState(cleared)).toBe("?view=all&q=alice");
    expect(hasActiveMailboxFilters({ ...cleared, q: "" })).toBe(false);
  });

  it("解析与序列化发件箱（已发送 / 草稿箱）参数", () => {
    expect(parseOutboxState("")).toEqual({
      tab: "sent",
      view: "sent",
      q: "",
      id: "",
    });
    expect(serializeOutboxState(parseOutboxState(""))).toBe("");

    const s = parseOutboxState("?tab=drafts&view=archived&q=alice&id=out-1");
    expect(s).toEqual({
      tab: "drafts",
      view: "archived",
      q: "alice",
      id: "out-1",
    });
    expect(hasActiveOutboxFilters(s)).toBe(true);
    expect(serializeOutboxState(s)).toBe("?tab=drafts&view=archived&q=alice&id=out-1");
  });
});
