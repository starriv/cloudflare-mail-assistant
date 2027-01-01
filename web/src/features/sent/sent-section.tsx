import { OUTBOUND_MAILBOX_VIEWS, type OutboundMailboxView } from "@server/api/contract";
import { cn } from "cn";
import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useMailboxMessages } from "@/api";
import { AlertBannerCard } from "@/components/cards/alert-banner-card";
import { Select } from "@/components/controls";
import { SearchInput } from "@/components/search-input";
import { Button } from "@/components/ui/button";
import { DeleteMessagesDialog } from "@/features/messages/delete-messages-dialog";
import { SelectionBar } from "@/features/messages/selection-bar";
import { useMailAction } from "@/features/messages/use-mail-action";
import { useMailSearch } from "@/features/messages/use-mail-search";
import { useMailSelection } from "@/features/messages/use-mail-selection";
import { hasActiveOutboxFilters, type OutboxFilters, type OutboxViewState } from "@/lib/url-state";
import { SentTable } from "./sent-table";

export function SentSection({
  filters,
  selectedId,
  active,
  onChange,
  onOpen,
  onDeleted,
}: {
  filters: OutboxFilters;
  selectedId: string;
  active: boolean;
  onChange: (patch: Partial<OutboxViewState>, opts?: { replace?: boolean }) => void;
  onOpen: (id: string) => void;
  onDeleted?: (ids: string[]) => void;
}) {
  const { t } = useTranslation();

  const search = useMailSearch(filters.q, onChange);
  const query = useMailboxMessages(
    {
      view: filters.view,
      direction: "outbound",
      q: filters.q,
    },
    active && !search.invalid,
  );

  const patch = useMailAction();

  const items = useMemo(() => query.data?.pages.flatMap((p) => p.items) ?? [], [query.data]);
  const filtered = hasActiveOutboxFilters(filters);

  const selection = useMailSelection(items, JSON.stringify([active, search.pending, filters]));

  const handleToggleStar = useCallback(
    (id: string, nextStarred: boolean) => {
      patch.mutate({ id, patch: { isStarred: nextStarred } });
    },
    [patch],
  );

  return (
    <div className="flex flex-col gap-4 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="w-full sm:hidden">
          <Select
            aria-label={t("outbox.viewsAria")}
            value={filters.view}
            options={OUTBOUND_MAILBOX_VIEWS.map((value) => ({
              value,
              label: t(`outbox.views.${value}`),
            }))}
            onValueChange={(view) => onChange({ view: view as OutboundMailboxView })}
          />
        </div>
        <nav
          aria-label={t("outbox.viewsAria")}
          className="hidden flex-wrap items-center gap-1.5 pb-0.5 sm:flex"
        >
          {OUTBOUND_MAILBOX_VIEWS.map((v) => {
            const isCurrent = filters.view === v;
            return (
              <button
                key={v}
                type="button"
                aria-pressed={isCurrent}
                onClick={() => !isCurrent && onChange({ view: v })}
                className={cn(
                  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] sm:px-3.5 font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-glaze-accent forced-colors:aria-[pressed=true]:outline-2",
                  isCurrent
                    ? "cursor-default bg-glaze-active-bg text-glaze-active-fg"
                    : "cursor-pointer bg-glaze-pill text-glaze-label hover:bg-glaze-soft-hover hover:text-glaze-ink",
                )}
              >
                <span>{t(`outbox.views.${v}`)}</span>
              </button>
            );
          })}
        </nav>

        <search className="min-w-0 flex-1 basis-[260px] sm:max-w-[360px]">
          <form method="get" action="/dashboard/sent" onSubmit={search.submit}>
            <SearchInput
              aria-label={t("outbox.searchAria")}
              name="q"
              type="search"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder={t("outbox.searchPlaceholder")}
              {...search.input}
            />
          </form>
        </search>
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
          <SelectionBar {...selection.bar} inbound={false} />

          {query.isError && !query.isFetchNextPageError && (
            <AlertBannerCard
              tone="coral"
              title={t("outbox.loadFailed")}
              description={query.error.message}
              actionLabel={t("common.retry")}
              onAction={() => query.refetch()}
            />
          )}

          {!items.length && query.isError ? null : items.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-inner bg-glaze-soft py-12 text-center text-glaze-muted">
              <p role="status" className="m-0 text-[14px] font-medium">
                {filtered ? t("messages.emptySearch") : t(`outbox.empty.${filters.view}`)}
              </p>
              {filters.view !== "all" && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className={filtered ? "" : "sm:hidden"}
                  onClick={() => onChange({ view: "all" })}
                >
                  {filtered ? t("outbox.expandSearch") : t("outbox.views.all")}
                </Button>
              )}
            </div>
          ) : (
            <SentTable
              items={items}
              selectedId={selectedId}
              selection={selection.table}
              keyword={filters.q}
              hasMore={Boolean(query.hasNextPage)}
              onToggleStar={handleToggleStar}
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
    </div>
  );
}
