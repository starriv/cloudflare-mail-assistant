import { cn } from "cn";
import { useTranslation } from "react-i18next";
import { useMessages } from "@/api/queries";
import { AlertBannerCard } from "@/components/cards/alert-banner-card";
import { Button } from "@/components/ui/button";
import { Tile } from "@/components/ui/tile";
import { type Filters, hasActiveFilters, type ViewState } from "@/lib/url-state";
import { MessageFilters } from "./message-filters";
import { MessageTable } from "./message-table";

export interface MessagesSectionProps {
  filters: Filters;
  selectedId?: string;
  onChange: (patch: Partial<ViewState>, opts?: { replace?: boolean }) => void;
  onOpen: (id: string) => void;
}

export function MessagesSection({ filters, selectedId, onChange, onOpen }: MessagesSectionProps) {
  const { t } = useTranslation();
  const query = useMessages(filters);
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];
  const filtered = hasActiveFilters(filters);
  const stale = query.isPlaceholderData;

  return (
    <Tile size="f" tone="white" className="flex flex-col gap-4">
      <MessageFilters filters={filters} onChange={onChange} />

      {query.isError && !query.isFetchNextPageError && (
        <AlertBannerCard
          tone="coral"
          title={t("messages.loadFailed")}
          description={query.error.message}
          actionLabel={t("common.retry")}
          onAction={() => query.refetch()}
        />
      )}

      {query.isPending ? (
        <p className="m-0 py-10 text-center text-[13.5px] text-glaze-subtle" aria-live="polite">
          {t("messages.loadingList")}
        </p>
      ) : items.length === 0 && !query.isError ? (
        <div className="flex flex-col items-center gap-3 rounded-inner bg-glaze-soft py-10 text-center text-glaze-muted">
          <p className="m-0 text-[14px] font-medium">
            {filtered ? t("messages.emptyFiltered") : t("messages.emptyRange")}
          </p>
          {filtered ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onChange({ q: "", action: "", category: "", escalated: false })}
            >
              {t("messages.clearFilters")}
            </Button>
          ) : (
            filters.range !== "30d" && (
              <Button variant="secondary" size="sm" onClick={() => onChange({ range: "30d" })}>
                {t("messages.view30d")}
              </Button>
            )
          )}
        </div>
      ) : (
        <div
          className={cn("transition-opacity duration-150", stale && "opacity-60")}
          aria-busy={stale}
        >
          <MessageTable items={items} selectedId={selectedId} onOpen={onOpen} />
        </div>
      )}

      {query.isFetchNextPageError && (
        <p role="alert" className="m-0 text-center text-[13px] font-medium text-glaze-danger-fg">
          {t("messages.loadMoreFailed", { message: query.error?.message ?? "" })}
        </p>
      )}

      {query.hasNextPage && (
        <div className="flex justify-center pt-1">
          <Button
            variant="secondary"
            onClick={() => query.fetchNextPage()}
            disabled={query.isFetchingNextPage}
          >
            {query.isFetchingNextPage ? t("common.loading") : t("messages.loadMore")}
          </Button>
        </div>
      )}
    </Tile>
  );
}
