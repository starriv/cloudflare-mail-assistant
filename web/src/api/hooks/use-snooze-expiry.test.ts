import type { MailboxCounts } from "@server/api/contract";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { glanceKeys } from "../domains/glance-keys";
import { mailboxKeys } from "../domains/mailbox";
import { statsKeys } from "../domains/stats";
import { mailboxClockOffset, watchMailboxExpiry } from "./use-snooze-expiry";

const serverTime = Date.parse("2026-12-30T09:00:00Z");
const until = new Date(serverTime + 10_000).toISOString();
const counts: MailboxCounts = {
  generatedAt: new Date(serverTime).toISOString(),
  nextSnoozedUntil: until,
  focusUnread: 0,
  inboxUnread: 0,
  quarantineUnread: 0,
  snoozedCount: 1,
  totalUnread: 0,
};
const awake = { ...counts, generatedAt: until, nextSnoozedUntil: null, snoozedCount: 0 };

function setup(skew = 0, initial = counts) {
  vi.useFakeTimers();
  vi.setSystemTime(serverTime + skew);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const fetchCounts = vi.fn<() => Promise<MailboxCounts>>().mockResolvedValue(awake);
  const observer = new QueryObserver(client, {
    queryKey: mailboxKeys.counts(),
    initialData: initial,
    queryFn: fetchCounts,
  });
  observer.subscribe(() => {});
  return { client, fetchCounts };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("mailbox snooze expiry", () => {
  it.each([-600_000, 600_000])("uses elapsed time with a %i ms device skew", async (skew) => {
    const { client, fetchCounts } = setup(skew);
    const keys = [statsKeys.range("7d"), glanceKeys.detail(), mailboxKeys.lists()];
    for (const key of keys) client.setQueryData(key, {});
    await vi.advanceTimersByTimeAsync(4_000);
    expect(mailboxClockOffset(client.getQueryState<MailboxCounts>(mailboxKeys.counts()))).toBe(
      -skew,
    );
    const stop = watchMailboxExpiry(client, until);
    await vi.advanceTimersByTimeAsync(5_999);
    expect(fetchCounts).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(101);
    expect(fetchCounts).toHaveBeenCalledTimes(1);
    for (const key of keys) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    await vi.advanceTimersByTimeAsync(90_000);
    expect(fetchCounts).toHaveBeenCalledTimes(1);
    stop?.();
  });

  it("backs off after a failed refetch and waits for the corrected deadline if still early", async () => {
    const { client, fetchCounts } = setup();
    fetchCounts.mockRejectedValueOnce(new Error("unavailable")).mockResolvedValueOnce({
      ...counts,
      generatedAt: new Date(serverTime - 20_000).toISOString(),
    });
    const stop = watchMailboxExpiry(client, until);
    await vi.advanceTimersByTimeAsync(15_099);
    expect(fetchCounts).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchCounts).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(fetchCounts).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(101);
    expect(fetchCounts).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(90_000);
    expect(fetchCounts).toHaveBeenCalledTimes(3);
    stop?.();
  });

  it("limits requests for an unchanged legacy response and cancels pending retries", async () => {
    const legacy = { ...counts, generatedAt: undefined };
    const { client, fetchCounts } = setup(600_000, legacy);
    fetchCounts.mockResolvedValue(legacy);
    const stop = watchMailboxExpiry(client, until);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(fetchCounts).toHaveBeenCalledTimes(4);
    stop?.();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(fetchCounts).toHaveBeenCalledTimes(4);
  });
});
