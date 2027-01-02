import { describe, expect, it, vi } from "vitest";
import { authKeys, authQueries } from "./auth";
import { mailboxApi, mailboxKeys, mailboxListOptions } from "./mailbox";
import { policyKeys, policyQueries } from "./policy";
import { statsKeys, statsQueries } from "./stats";
import { telegramKeys, telegramQueries } from "./telegram";

const SAMPLE_FILTERS = { view: "all", range: "7d", q: "invoice", outcome: "forward" } as const;

describe("hierarchical query keys", () => {
  it("groups message lists and details under mailboxKeys.all", () => {
    const listKey = mailboxKeys.list(SAMPLE_FILTERS);
    const detailKey = mailboxKeys.detail("abc-123");

    expect(listKey.slice(0, 1)).toEqual(mailboxKeys.all);
    expect(listKey.slice(0, 2)).toEqual(mailboxKeys.lists());
    expect(mailboxKeys.ruleSamples().slice(0, 2)).toEqual(mailboxKeys.lists());
    expect(detailKey.slice(0, 1)).toEqual(mailboxKeys.all);
    expect(detailKey.slice(0, 2)).toEqual(mailboxKeys.details());
  });

  it("groups policy, stats, auth, and telegram keys under their domain roots", () => {
    expect(policyKeys.settings().slice(0, 1)).toEqual(policyKeys.all);
    expect(policyKeys.rules().slice(0, 1)).toEqual(policyKeys.all);
    expect(statsKeys.range("30d").slice(0, 1)).toEqual(statsKeys.all);
    expect(authKeys.me().slice(0, 1)).toEqual(authKeys.all);
    expect(telegramKeys.status().slice(0, 1)).toEqual(telegramKeys.all);
  });
});

describe("queryOptions factories", () => {
  it("builds typed queryOptions and infiniteQueryOptions contracts", () => {
    expect(authQueries.me().queryKey).toEqual(authKeys.me());
    expect(authQueries.me().staleTime).toBe(Number.POSITIVE_INFINITY);

    expect(statsQueries.byRange("1d").queryKey).toEqual(statsKeys.range("1d"));
    expect(policyQueries.settings().queryKey).toEqual(policyKeys.settings());
    expect(policyQueries.rules().queryKey).toEqual(policyKeys.rules());
    expect(telegramQueries.status().queryKey).toEqual(telegramKeys.status());

    const listOpts = mailboxListOptions(SAMPLE_FILTERS);
    expect(listOpts.queryKey).toEqual(mailboxKeys.list(SAMPLE_FILTERS));
    expect(listOpts.initialPageParam).toBeNull();
    expect(listOpts.getNextPageParam({ items: [], nextCursor: "c2" }, [], null, [])).toBe("c2");

    expect(mailboxApi.rawUrl("id/with space")).toBe(
      "/dashboard/api/mailbox/messages/id%2Fwith%20space/raw",
    );
  });
});

it("发送草稿携带已核对的完整收件人，重试请求体一致且旧调用仍为空请求体", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => Response.json({}));
  vi.stubGlobal("fetch", fetch);
  try {
    const reviewed = {
      to: [{ name: "Alice", address: "alice@example.com" }],
      cc: [{ address: "copy@example.com" }],
      bcc: [],
    };
    await mailboxApi.sendDraft("saved", "attempt-1", reviewed);
    await mailboxApi.sendDraft("saved", "attempt-1", reviewed);
    await mailboxApi.sendDraft("legacy", "attempt-2");
    const first = fetch.mock.calls[0]?.[1];
    expect(first).toMatchObject({
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": "attempt-1" },
      body: JSON.stringify({ expectedRecipients: reviewed }),
    });
    expect(fetch.mock.calls[1]?.[1]?.body).toBe(first?.body);
    expect(fetch.mock.calls[2]?.[1]?.body).toBeUndefined();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("规则试跑只请求最近 30 天内保留原文的 50 封邮件", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(Response.json({ items: [], nextCursor: null }));
  vi.stubGlobal("fetch", fetch);
  try {
    await mailboxApi.ruleSamples();
    expect(fetch).toHaveBeenCalledTimes(1);
    const url = new URL(String(fetch.mock.calls[0]?.[0]), "https://example.com");
    expect(url.pathname).toBe("/dashboard/api/messages");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      range: "30d",
      rawOnly: "1",
      limit: "50",
    });
  } finally {
    vi.unstubAllGlobals();
  }
});
