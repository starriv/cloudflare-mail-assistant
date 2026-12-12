import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import type { Page } from "@/lib/url-state";
import { glanceKeys } from "../domains/glance-keys";
import { mailboxKeys } from "../domains/mailbox";
import { messageKeys } from "../domains/messages";
import { statsKeys } from "../domains/stats";

/** 刷新按钮在 overview、glance（AI 速览）、messages（收件箱）与 sent（发件箱）页显示 */
export function usePageRefresh(page: Page) {
  const client = useQueryClient();
  const isFetchingOverview = useIsFetching({ queryKey: statsKeys.all }) > 0;
  const isFetchingGlance = useIsFetching({ queryKey: glanceKeys.all }) > 0;
  const isFetchingMailbox = useIsFetching({ queryKey: mailboxKeys.all }) > 0;
  const isFetchingLegacy = useIsFetching({ queryKey: messageKeys.all }) > 0;
  const isRefreshing =
    (page !== "sent" && isFetchingGlance) ||
    (page === "overview" ? isFetchingOverview : isFetchingMailbox || isFetchingLegacy);

  const refresh = useCallback(() => {
    if (page !== "sent") void client.invalidateQueries({ queryKey: glanceKeys.all });
    if (page === "overview") {
      void client.invalidateQueries({ queryKey: statsKeys.all });
    } else if (page === "glance") {
      void client.invalidateQueries({ queryKey: mailboxKeys.counts() });
    } else {
      void client.invalidateQueries({ queryKey: mailboxKeys.all });
      void client.invalidateQueries({ queryKey: messageKeys.all });
    }
  }, [client, page]);

  return { isRefreshing, refresh };
}
