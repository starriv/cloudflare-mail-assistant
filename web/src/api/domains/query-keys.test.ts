import { describe, expect, it } from "vitest";
import type { Filters } from "@/lib/url-state";
import { authKeys, authQueries } from "./auth";
import { messageKeys, messageQueries, messagesApi } from "./messages";
import { policyKeys, policyQueries } from "./policy";
import { statsKeys, statsQueries } from "./stats";
import { telegramKeys, telegramQueries } from "./telegram";

const SAMPLE_FILTERS: Filters = {
  range: "7d",
  q: "invoice",
  action: "forward",
  category: "",
  escalated: false,
};

describe("hierarchical query keys", () => {
  it("groups message lists and details under messageKeys.all", () => {
    const listKey = messageKeys.list(SAMPLE_FILTERS);
    const detailKey = messageKeys.detail("abc-123");

    expect(listKey.slice(0, 1)).toEqual(messageKeys.all);
    expect(listKey.slice(0, 2)).toEqual(messageKeys.lists());
    expect(detailKey.slice(0, 1)).toEqual(messageKeys.all);
    expect(detailKey.slice(0, 2)).toEqual(messageKeys.details());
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

    const listOpts = messageQueries.list(SAMPLE_FILTERS);
    expect(listOpts.queryKey).toEqual(messageKeys.list(SAMPLE_FILTERS));
    expect(listOpts.initialPageParam).toBeNull();
    expect(listOpts.getNextPageParam({ items: [], nextCursor: "c2" }, [], null, [])).toBe("c2");

    expect(messagesApi.rawUrl("id/with space")).toBe(
      "/dashboard/api/messages/id%2Fwith%20space/raw",
    );
  });
});
