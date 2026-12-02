import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import type { Page } from "@/lib/url-state";
import { mailboxKeys } from "../domains/mailbox";
import { messageKeys } from "../domains/messages";
import { statsKeys } from "../domains/stats";

/** 刷新按钮在 overview、messages（收件箱）与 sent（发件箱）页显示 */
export function usePageRefresh(page: Page) {
  const client = useQueryClient();
  const isFetchingOverview = useIsFetching({ queryKey: statsKeys.all }) > 0;
  const isFetchingMailbox = useIsFetching({ queryKey: mailboxKeys.all }) > 0;
  const isFetchingLegacy = useIsFetching({ queryKey: messageKeys.all }) > 0;
  const isRefreshing =
    page === "overview" ? isFetchingOverview : isFetchingMailbox || isFetchingLegacy;

  const refresh = useCallback(() => {
    if (page === "overview") {
      void client.invalidateQueries({ queryKey: statsKeys.all });
    } else {
      void client.invalidateQueries({ queryKey: mailboxKeys.all });
      void client.invalidateQueries({ queryKey: messageKeys.all });
    }
  }, [client, page]);

  return { isRefreshing, refresh };
}
