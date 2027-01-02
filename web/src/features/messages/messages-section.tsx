import { useCallback, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useMailboxCounts, useMailboxMessages } from "@/api";
import { mailboxClockOffset } from "@/api/hooks/use-snooze-expiry";
import { AlertBannerCard } from "@/components/cards/alert-banner-card";
import { Button } from "@/components/ui/button";
import { Tile } from "@/components/ui/tile";
import { GlanceMiniBar } from "@/features/glance/glance-mini-bar";
import { DeleteMessagesDialog } from "@/features/messages/delete-messages-dialog";
import { SelectionBar } from "@/features/messages/selection-bar";
import { useMailAction } from "@/features/messages/use-mail-action";
import { useMailSearch } from "@/features/messages/use-mail-search";
import { useMailSelection } from "@/features/messages/use-mail-selection";
import {
  EMPTY_MAILBOX_FILTERS,
  hasActiveMailboxFilters,
  type MailboxFilters,
  type MailboxViewState,
} from "@/lib/url-state";
import { useCopy } from "@/lib/use-copy";
import { MessageFilters } from "./message-filters";
import { MessageTable } from "./message-table";
import { useFollowUp } from "./use-follow-up";

export interface MessagesSectionProps {
  filters: MailboxFilters;
  selectedId?: string;
  onChange: (patch: Partial<MailboxViewState>, opts?: { replace?: boolean }) => void;
  onOpen: (id: string) => void;
  onDeleted?: (ids: string[]) => void;
}

export function MessagesSection({
  filters,
  selectedId,
  onChange,
  onOpen,
  onDeleted,
}: MessagesSectionProps) {
  const { t } = useTranslation();

  const search = useMailSearch(filters.q, onChange);
  const query = useMailboxMessages({ ...filters, direction: "inbound" }, !search.invalid);
  const countsQuery = useMailboxCounts();

  const patch = useMailAction();
  const { changeFollowUp, pendingFollowUpIds } = useFollowUp(filters.followUp);

  const items = useMemo(() => query.data?.pages.flatMap((p) => p.items) ?? [], [query.data]);
  const filtered = hasActiveMailboxFilters(filters);
  const filterStart = useRef<HTMLDivElement>(null);
  const onlySearch = Boolean(filters.q) && !hasActiveMailboxFilters({ ...filters, q: "" });

  const selection = useMailSelection(items, JSON.stringify([search.pending, filters]));

  const handleToggleStar = useCallback(
    (id: string, nextStarred: boolean) => {
      patch.mutate({ id, patch: { isStarred: nextStarred } });
    },
    [patch],
  );

  const copy = useCopy();
  const handleCopyValue = (label: string, value: string) =>
    void copy(value, t("mailbox.copiedValue", { label }));

  return (
    <Tile size="f" tone="white" className="flex flex-col gap-4 max-md:gap-2.5 max-md:pt-3">
      <GlanceMiniBar />
      <div ref={filterStart} tabIndex={-1} className="outline-none">
        <MessageFilters
          search={search}
          filters={filters}
          counts={countsQuery.data}
          onChange={onChange}
        />
      </div>

      {search.invalid ? (
        <p
          id={search.errorId}
          role="alert"
          className="m-0 py-6 text-center text-sm font-medium text-glaze-danger-fg"
        >
          {search.error}
        </p>
      ) : search.pending || query.isPending ? (
        <p role="status" className="m-0 py-10 text-center text-[13.5px] text-glaze-subtle">
          {t("messages.loadingList")}
        </p>
      ) : (
        <>
          <SelectionBar {...selection.bar} inbound={true} />

          {query.isError && !query.isFetchNextPageError && (
            <AlertBannerCard
              tone="coral"
              title={t("messages.loadFailed")}
              description={query.error.message}
              actionLabel={t("common.retry")}
              onAction={() => query.refetch()}
            />
          )}

          {!items.length && query.isError ? null : items.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-inner bg-glaze-soft py-10 text-center text-glaze-muted">
              <p role="status" className="m-0 text-[14px] font-medium">
                {onlySearch
                  ? t("messages.emptySearch")
                  : filters.followUp === "pending"
                    ? t("mailbox.followUp.empty")
                    : filtered
                      ? t("messages.emptyFiltered")
                      : t(`mailbox.empty.${filters.view}`)}
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {filters.followUp === "pending" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => onChange({ followUp: "done" })}
                  >
                    {t("mailbox.followUp.viewDone")}
                  </Button>
                )}
                {filters.view !== "all" && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className={filtered ? "" : "md:hidden"}
                    onClick={() => onChange({ view: "all" })}
                  >
                    {!filtered
                      ? t("mailbox.views.all")
                      : onlySearch
                        ? t("messages.expandSearch")
                        : t("messages.expandFiltered")}
                  </Button>
                )}
                {filters.q && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      onChange({ ...EMPTY_MAILBOX_FILTERS, q: "" });
                      filterStart.current?.querySelector("input")?.focus();
                    }}
                  >
                    {onlySearch ? t("messages.clearSearch") : t("messages.clearAll")}
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <MessageTable
              items={items}
              now={Date.now() + mailboxClockOffset(countsQuery)}
              selectedId={selectedId}
              selection={selection.table}
              filters={filters}
              hasMore={Boolean(query.hasNextPage)}
              onToggleStar={handleToggleStar}
              onFollowUp={changeFollowUp}
              pendingFollowUpIds={pendingFollowUpIds}
              onCopyValue={handleCopyValue}
              onCategory={(category) => {
                onChange({ category });
                filterStart.current?.focus({ preventScroll: true });
                filterStart.current?.scrollIntoView({ block: "nearest" });
              }}
              onOpen={onOpen}
            />
          )}

          {query.isFetchNextPageError && (
            <p
              role="alert"
              className="m-0 text-center text-[13px] font-medium text-glaze-danger-fg"
            >
              {t("messages.loadMoreFailed", { message: query.error?.message ?? "" })}
            </p>
          )}

          {query.hasNextPage && (
            <div className="flex justify-center pt-1">
              <Button
                type="button"
                variant="secondary"
                onClick={() => query.fetchNextPage()}
                disabled={query.isFetching || selection.batch.isPending}
              >
                {query.isFetchingNextPage
                  ? t("common.loading")
                  : query.isFetchNextPageError
                    ? t("common.retry")
                    : t("messages.loadMore")}
              </Button>
            </div>
          )}
        </>
      )}
      <DeleteMessagesDialog {...selection.deletion} onDeleted={onDeleted} />
    </Tile>
  );
}
