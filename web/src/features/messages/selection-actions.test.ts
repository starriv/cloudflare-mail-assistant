import { expect, it } from "vitest";
import { followUpActions, selectionActions, toggleMailRange } from "./selection-actions";

const saved = { id: "saved", isRead: true, archivedAt: "2026-12-20T11:00:00Z" };
const fresh = { id: "new", isRead: false, archivedAt: null };
it("对全已读、全归档的选择提供反向操作", () => {
  expect(selectionActions([saved])).toEqual({
    read: { op: "mark_unread", ids: ["saved"] },
    archive: { op: "unarchive", ids: ["saved"] },
  });
});
it("混合选择只更新未读、未归档的邮件", () => {
  expect(selectionActions([fresh, saved])).toEqual({
    read: { op: "mark_read", ids: ["new"] },
    archive: { op: "archive", ids: ["new"] },
  });
});
it("已读状态和归档状态独立判断", () => {
  expect(selectionActions([{ ...fresh, isRead: true }, saved])).toEqual({
    read: { op: "mark_unread", ids: ["new", "saved"] },
    archive: { op: "archive", ids: ["new"] },
  });
});

const none = { id: "none", direction: "inbound", followUp: "none" } as const;
const pending = { id: "pending", direction: "inbound", followUp: "pending" } as const;
const done = { id: "done", direction: "inbound", followUp: "done" } as const;

it("跟进菜单仅提供对应状态的有效操作，完成后可重新跟进或清除", () => {
  expect(followUpActions([none])).toEqual([{ id: "add", op: "follow_up", ids: ["none"] }]);
  expect(followUpActions([pending])).toEqual([
    { id: "complete", op: "complete_follow_up", ids: ["pending"] },
    { id: "clear", op: "clear_follow_up", ids: ["pending"] },
  ]);
  expect(followUpActions([done])).toEqual([
    { id: "reopen", op: "reopen_follow_up", ids: ["done"] },
    { id: "clear", op: "clear_follow_up", ids: ["done"] },
  ]);
});

it("混选时新增跟进不重开已完成邮件，完成仅作用于待跟进邮件", () => {
  expect(followUpActions([pending, none, done, { ...pending, id: "second" }])).toEqual([
    { id: "complete", op: "complete_follow_up", ids: ["pending", "second"] },
    { id: "add", op: "follow_up", ids: ["none"] },
    { id: "reopen", op: "reopen_follow_up", ids: ["done"] },
    { id: "clear", op: "clear_follow_up", ids: ["pending", "second", "done"] },
  ]);
});

it("空选择及发件不提供收件跟进操作", () => {
  expect(followUpActions([])).toEqual([]);
  expect(followUpActions([{ ...none, direction: "outbound" }])).toEqual([]);
});

it("Shift 正反向连续选择与取消，锚点消失时仅选当前行", () => {
  const rows = [saved, { id: "mid" }, fresh, { id: "last" }];
  const checked = toggleMailRange(rows, new Set(["new", "last"]), "saved", "new");
  expect(checked).toEqual(new Set(["saved", "mid", "new", "last"]));
  expect(toggleMailRange(rows, checked, "new", "saved")).toEqual(new Set(["last"]));
  expect(toggleMailRange(rows, new Set(), "new", "gone")).toEqual(new Set(["new"]));
});
