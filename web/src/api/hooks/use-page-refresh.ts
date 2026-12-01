import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import type { Page } from "@/lib/url-state";
import { messageKeys } from "../domains/messages";
import { statsKeys } from "../domains/stats";

/** 刷新按钮只在 overview 和 messages 页显示 */
export function usePageRefresh(page: Page) {
  const client = useQueryClient();
  const queryKey = page === "overview" ? statsKeys.all : messageKeys.all;
  const isRefreshing = useIsFetching({ queryKey }) > 0;

  const refresh = useCallback(() => {
    void client.invalidateQueries({ queryKey });
  }, [client, queryKey]);

  return { isRefreshing, refresh };
}
