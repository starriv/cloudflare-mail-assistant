import type { MailboxCounts } from "@server/api/contract";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent } from "react";
import { refreshQueries } from "../core/refresh";
import { glanceKeys } from "../domains/glance-keys";
import { mailboxKeys, useMailboxCounts } from "../domains/mailbox";
import { statsKeys } from "../domains/stats";

// Anchor server time to receipt of the counts response, not the time a component mounts.
export function mailboxClockOffset(counts?: {
  data: MailboxCounts | undefined;
  dataUpdatedAt: number;
}) {
  const serverTime = Date.parse(counts?.data?.generatedAt ?? "");
  return counts && Number.isFinite(serverTime) ? serverTime - counts.dataUpdatedAt : 0;
}

function scheduleExpiry(
  until: string | null | undefined,
  offset: () => number,
  refresh: () => Promise<boolean>,
) {
  if (!until) return;
  const due = Date.parse(until);
  if (!Number.isFinite(due)) return;

  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  let backoff = 0;
  const remaining = () => due - (Date.now() + offset());
  const schedule = () => {
    // Browsers clamp long timers. Recheck the deadline after a sleeping tab resumes.
    timer = setTimeout(check, Math.min(Math.max(remaining() + 100, backoff), 2_147_483_647));
  };
  async function check() {
    if (remaining() <= 0) {
      const retry = await refresh();
      if (!retry || stopped) return;
      backoff = Math.min(60_000, backoff ? backoff * 2 : 5_000);
    }
    schedule();
  }
  schedule();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

export function useSnoozeExpiry(until: string | null | undefined, refresh: () => void) {
  const offset = mailboxClockOffset(useMailboxCounts(false));
  const onExpire = useEffectEvent(async () => {
    refresh();
    return false;
  });
  useEffect(() => scheduleExpiry(until, () => offset, onExpire), [until, offset]);
  return offset;
}

// The next message to wake may be absent from the current page, including the entire Focus list.
export function watchMailboxExpiry(client: QueryClient, until: string | null | undefined) {
  const key = mailboxKeys.counts();
  const counts = () => client.getQueryState<MailboxCounts>(key);
  return scheduleExpiry(
    until,
    () => mailboxClockOffset(counts()),
    async () => {
      await Promise.all([
        refreshQueries(client, key),
        refreshQueries(client, mailboxKeys.lists()),
        refreshQueries(client, glanceKeys.all),
        refreshQueries(client, statsKeys.all),
      ]);
      // An early response or failed refetch preserves the old deadline. React's
      // effect won't restart for that value, so retry using the latest server time.
      return counts()?.data?.nextSnoozedUntil === until;
    },
  );
}

export function useMailboxExpiry(until: string | null | undefined) {
  const client = useQueryClient();
  useEffect(() => watchMailboxExpiry(client, until), [client, until]);
}
