import type { GlanceResponse, GlanceTodoDto } from "@server/api/contract";
import { MutationObserver, QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  glanceApi,
  glanceKeys,
  glanceQueries,
  patchGlanceTodoOptions,
  refreshGlanceOptions,
} from "./glance";
import { batchMessageOptions, mailboxApi, mailboxKeys } from "./mailbox";
import { statsKeys } from "./stats";

const date = "2026-01-01T00:00:00Z";
const todo: GlanceTodoDto = {
  id: "todo",
  title: "Reply",
  detail: "",
  fingerprint: "reply",
  priority: "medium",
  dueAt: null,
  status: "open",
  sourceMessageIds: ["id"],
  sourceThreadIds: [],
  firstSeenAt: date,
  lastSeenAt: date,
  completedAt: null,
  updatedAt: date,
  sources: [],
};
const initial: GlanceResponse = {
  state: {
    generation: 1,
    status: "ready",
    windowHours: 24,
    windowMaxMessages: 20,
    windowStart: date,
    windowEnd: date,
    sourceCount: 0,
    focusCount: 0,
    normalCount: 0,
    latestMessageAt: null,
    triggerReason: "manual",
    triggerMessageId: null,
    report: { overview: "", importantItems: [], normalItems: [], lowPriorityGroups: [] },
    lastError: null,
    updatedAt: date,
    lastSucceededAt: date,
  },
  config: { enabled: true, windowHours: 24, maxMessages: 20 },
  todos: [todo],
  sources: {},
};
const queryKey = glanceKeys.detail();
const stats = statsKeys.range("7d");
function setup() {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  client.setQueryData(queryKey, initial);
  client.setQueryData(stats, {});
  const observer = new QueryObserver(client, glanceQueries.detail());
  const stop = observer.subscribe(() => {});
  return { client, stop };
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("速览和待办同步", () => {
  it("手动更新后直接复用返回的速览，并让总览重新读取统计", async () => {
    const { client, stop } = setup();
    const next = { ...initial, state: { ...initial.state, generation: 2, windowHours: 72 } };
    const post = vi.spyOn(glanceApi, "refresh").mockResolvedValue(next);
    const get = vi.spyOn(glanceApi, "get").mockResolvedValue(initial);
    await new MutationObserver(client, refreshGlanceOptions(client)).mutate({ windowHours: 72 });
    expect(post).toHaveBeenCalledWith({ windowHours: 72 });
    expect(get).not.toHaveBeenCalled();
    expect(client.getQueryData(queryKey)).toEqual(next);
    expect(client.getQueryState(stats)?.isInvalidated).toBe(true);
    stop();
  });
  it("较迟返回的刷新结果不能重新打开刚完成的待办", async () => {
    const { client, stop } = setup();
    const current = { ...initial, todos: [{ ...todo, status: "done" as const }] };
    vi.spyOn(glanceApi, "get").mockResolvedValue(current);
    vi.spyOn(glanceApi, "refresh").mockImplementation(async () => {
      client.setQueryData(queryKey, current);
      return initial;
    });
    await new MutationObserver(client, refreshGlanceOptions(client)).mutate({});
    expect(glanceApi.get).toHaveBeenCalledOnce();
    expect(client.getQueryData(queryKey)).toEqual(current);
    stop();
  });
  it("刷新报错后重新读取最新错误状态", async () => {
    const { client, stop } = setup();
    const error = {
      ...initial,
      state: { ...initial.state, status: "error" as const, lastError: "retry" },
    };
    vi.spyOn(glanceApi, "get").mockResolvedValue(error);
    vi.spyOn(glanceApi, "refresh").mockRejectedValue(new Error("failed"));
    await expect(
      new MutationObserver(client, refreshGlanceOptions(client)).mutate({}),
    ).rejects.toThrow("failed");
    expect(client.getQueryData(queryKey)).toEqual(error);
    stop();
  });
  it("完成待办时先同步缓存，读取最新邮件状态前保持操作挂起", async () => {
    const { client, stop } = setup();
    client.setQueryData(mailboxKeys.counts(), {});
    const done = { ...todo, status: "done" as const };
    vi.spyOn(glanceApi, "patchTodo").mockResolvedValue({ todo: done, markedReadCount: 1 });
    let finish!: (response: GlanceResponse) => void;
    vi.spyOn(glanceApi, "get").mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const observer = new MutationObserver(client, patchGlanceTodoOptions(client));
    const update = observer.mutate({ id: todo.id, status: "done", markMessagesRead: true });
    await vi.waitFor(() => expect(glanceApi.get).toHaveBeenCalledOnce());
    expect(observer.getCurrentResult().isPending).toBe(true);
    expect(client.getQueryData<GlanceResponse>(queryKey)?.todos).toEqual([done]);
    expect(client.getQueryState(mailboxKeys.counts())?.isInvalidated).toBe(true);
    finish({ ...initial, todos: [done] });
    await update;
    expect(observer.getCurrentResult().isPending).toBe(false);
    stop();
  });
  it("后台整理完成时同步总览统计", async () => {
    const { client, stop } = setup();
    client.setQueryData(queryKey, { ...initial, state: { ...initial.state, status: "running" } });
    vi.spyOn(glanceApi, "get").mockResolvedValue(initial);
    await client.invalidateQueries({ queryKey });
    expect(client.getQueryState(stats)?.isInvalidated).toBe(true);
    stop();
  });
  it("删除邮件后清除详情和全部正文缓存，并同步最新速览", async () => {
    const { client, stop } = setup();
    const keys = [
      mailboxKeys.detail("id"),
      ...(["auto", "show", "block"] as const).map((mode) => mailboxKeys.body("id", mode)),
    ];
    for (const key of keys) client.setQueryData(key, { id: "id" });
    client.setQueryData(mailboxKeys.ruleSamples(), { items: [{ id: "id" }] });
    client.setQueryData(mailboxKeys.body("other", "auto"), { id: "other" });
    vi.spyOn(glanceApi, "get").mockResolvedValue({ ...initial, todos: [] });
    vi.spyOn(mailboxApi, "batch").mockResolvedValue({ affected: 1 });
    await new MutationObserver(client, batchMessageOptions(client)).mutate({
      ids: ["id"],
      op: "delete",
    });
    for (const key of keys) expect(client.getQueryData(key)).toBeUndefined();
    expect(client.getQueryState(mailboxKeys.ruleSamples())?.isInvalidated).toBe(true);
    expect(client.getQueryData(mailboxKeys.body("other", "auto"))).toEqual({ id: "other" });
    expect(client.getQueryData<GlanceResponse>(queryKey)?.todos).toEqual([]);
    expect(glanceApi.get).toHaveBeenCalledOnce();
    stop();
  });
  it("用相同接口分批处理跨页全选的邮件，并去掉重复 ID", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({ affected: 100 }))
      .mockResolvedValueOnce(Response.json({ affected: 1 }));
    vi.stubGlobal("fetch", fetch);
    const ids = Array.from({ length: 101 }, (_, i) => String(i));
    expect(await mailboxApi.batch([...ids, "50"], "archive")).toEqual({ affected: 101 });
    expect(fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
      { ids: ids.slice(0, 100), op: "archive" },
      { ids: ["100"], op: "archive" },
    ]);
  });
  it("跨页清除跟进时只发送当前分批内的 ID 和对应原状态", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({ affected: 99 }))
      .mockResolvedValueOnce(Response.json({ affected: 1 }));
    vi.stubGlobal("fetch", fetch);
    const ids = Array.from({ length: 101 }, (_, i) => String(i));
    const expected = Object.fromEntries(ids.map((id) => [id, "pending" as const]));
    const result = await mailboxApi.batch([...ids, "50"], "clear_follow_up", {
      ...expected,
      "100": "done",
    });
    expect(result).toEqual({ affected: 100 });
    const bodies = fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    expect(Object.keys(bodies[0].expectedFollowUpById)).toEqual(ids.slice(0, 100));
    expect(bodies[1]).toEqual({
      ids: ["100"],
      op: "clear_follow_up",
      expectedFollowUpById: { "100": "done" },
    });
  });
});
