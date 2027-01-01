import type { RangeKey } from "@server/dashboard/contract";
import type { MouseEvent } from "react";
import {
  type MailboxFilters,
  navigate,
  PAGE_PATH,
  parseMailboxState,
  serializeMailboxState,
} from "@/lib/url-state";

// Dashboard counts include archived and snoozed mail, unlike the active inbox views.
export function overviewMailUrl(
  range: RangeKey,
  filter: Partial<Pick<MailboxFilters, "category" | "outcome" | "readStatus">>,
) {
  return (
    PAGE_PATH.messages +
    serializeMailboxState({ ...parseMailboxState(""), view: "all", range, ...filter })
  );
}

export function onOverviewLink(event: MouseEvent<HTMLAnchorElement>) {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  event.preventDefault();
  navigate(event.currentTarget.href);
}
