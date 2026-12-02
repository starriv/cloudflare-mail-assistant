import { Archive, CheckCircle, Trash } from "@phosphor-icons/react";
import type { BatchOp } from "@server/api/contract";
import { cn } from "cn";
import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  useBatchMessages,
  useDrafts,
  useMailboxCounts,
  useMailboxMessages,
  usePatchMessage,
} from "@/api";
import { AlertBannerCard } from "@/components/cards/alert-banner-card";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Tile } from "@/components/ui/tile";
import { useToast } from "@/components/ui/toast";
import {
  hasActiveMailboxFilters,
  type MailboxFilters,
  type MailboxViewState,
} from "@/lib/url-state";
import { MessageFilters } from "./message-filters";
import { MessageTable } from "./message-table";

export interface MessagesSectionProps {
  filters: MailboxFilters;
  selectedId?: string;
  onChange: (patch: Partial<MailboxViewState>, opts?: { replace?: boolean }) => void;
  onOpen: (id: string) => void;
  onCompose: () => void;
  onOpenDrafts: () => void;
  onDeleted?: (ids: string[]) => void;
}

export function MessagesSection({
  filters,
  selectedId,
  onChange,
  onOpen,
  onCompose,
  onOpenDrafts,
  onDeleted,
}: MessagesSectionProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const query = useMailboxMessages(filters);
  const countsQuery = useMailboxCounts();
  const draftsQuery = useDrafts();
  const batch = useBatchMessages();
  const patch = usePatchMessage();

  const items = useMemo(() => query.data?.pages.flatMap((p) => p.items) ?? [], [query.data]);
  const filtered = hasActiveMailboxFilters(filters);
  const stale = query.isPlaceholderData;

  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());
  const [confirmIds, setConfirmIds] = useState<string[] | null>(null);

  const visibleIdSet = useMemo(() => new Set(items.map((m) => m.id)), [items]);
  const visibleChecked = useMemo(
    () => [...checkedIds].filter((id) => visibleIdSet.has(id)),
    [checkedIds, visibleIdSet],
  );

  const toggleCheck = useCallback((id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleAll = useCallback(() => {
    setCheckedIds((prev) => {
      const allVisible = items.length > 0 && items.every((m) => prev.has(m.id));
      if (allVisible) return new Set();
      return new Set(items.map((m) => m.id));
    });
  }, [items]);

  const handleToggleStar = useCallback(
    (id: string, nextStarred: boolean) => {
      patch.mutate({ id, patch: { isStarred: nextStarred } });
    },
    [patch],
  );

  const handleCopyValue = useCallback(
    (label: string, value: string) => {
      void navigator.clipboard?.writeText(value).then(() => {
        toast({ title: t("mailbox.copiedValue", { label, value }), status: "normal" });
      });
    },
    [t, toast],
  );

  async function runBatch(op: BatchOp) {
    if (!visibleChecked.length) return;
    const ids = visibleChecked;
    try {
      const res = await batch.mutateAsync({ ids, op });
      setCheckedIds(new Set());
      toast({ title: t("mailbox.batchDone", { count: res.affected }), status: "normal" });
    } catch (err) {
      toast({
        title: t("messages.deleteFailed", {
          message: err instanceof Error ? err.message : String(err),
        }),
        status: "error",
      });
    }
  }

  async function confirmDelete() {
    if (!confirmIds?.length) return;
    const ids = confirmIds;
    try {
      const res = await batch.mutateAsync({ ids, op: "delete" });
      setConfirmIds(null);
      setCheckedIds((prev) => {
        const next = new Set(prev);
        for (const id of ids) next.delete(id);
        return next;
      });
      onDeleted?.(ids);
      toast({ title: t("messages.deleteSuccess", { count: res.affected }), status: "normal" });
    } catch (err) {
      toast({
        title: t("messages.deleteFailed", {
          message: err instanceof Error ? err.message : String(err),
        }),
        status: "error",
      });
    }
  }

  const archiveOp: BatchOp = filters.view === "archived" ? "unarchive" : "archive";

  return (
    <Tile size="f" tone="white" className="flex flex-col gap-4">
      <MessageFilters
        filters={filters}
        counts={countsQuery.data}
        draftCount={draftsQuery.data?.items.length ?? 0}
        onChange={onChange}
        onCompose={onCompose}
        onOpenDrafts={onOpenDrafts}
      />

      {visibleChecked.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-inner bg-glaze-active-bg px-4 py-2.5">
          <span className="text-[13px] font-semibold text-glaze-active-fg">
            {t("messages.selectedCount", { count: visibleChecked.length })}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setCheckedIds(new Set())}
            >
              {t("messages.clearSelection")}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={batch.isPending}
              onClick={() => void runBatch("mark_read")}
            >
              <CheckCircle size={14} weight="bold" aria-hidden="true" />
              {t("mailbox.markRead")}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={batch.isPending}
              onClick={() => void runBatch(archiveOp)}
            >
              <Archive size={14} weight="bold" aria-hidden="true" />
              {archiveOp === "archive" ? t("mailbox.archive") : t("mailbox.unarchive")}
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              onClick={() => setConfirmIds(visibleChecked)}
              disabled={batch.isPending}
            >
              <Trash size={14} weight="bold" aria-hidden="true" />
              {t("messages.deleteSelected", { count: visibleChecked.length })}
            </Button>
          </div>
        </div>
      )}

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
            {filtered ? t("messages.emptyFiltered") : t("mailbox.emptyView")}
          </p>
          {filtered ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => onChange({ q: "", category: "", hasKeyInfo: "", unreadOnly: false })}
            >
              {t("messages.clearFilters")}
            </Button>
          ) : (
            filters.view !== "all" && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => onChange({ view: "all" })}
              >
                {t("mailbox.views.all")}
              </Button>
            )
          )}
        </div>
      ) : (
        <div
          className={cn("transition-opacity duration-150", stale && "opacity-60")}
          aria-busy={stale}
        >
          <MessageTable
            items={items}
            selectedId={selectedId}
            checkedIds={checkedIds}
            onToggleCheck={toggleCheck}
            onToggleAll={toggleAll}
            onToggleStar={handleToggleStar}
            onCopyValue={handleCopyValue}
            onDeleteOne={(id) => setConfirmIds([id])}
            onOpen={onOpen}
          />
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
            type="button"
            variant="secondary"
            onClick={() => query.fetchNextPage()}
            disabled={query.isFetchingNextPage}
          >
            {query.isFetchingNextPage ? t("common.loading") : t("messages.loadMore")}
          </Button>
        </div>
      )}

      <Dialog
        open={confirmIds !== null}
        onOpenChange={(open) => {
          if (!open && !batch.isPending) setConfirmIds(null);
        }}
        title={t("messages.deleteConfirmTitle")}
        description={t("messages.deleteConfirmDesc", { count: confirmIds?.length ?? 0 })}
        footer={
          <div className="flex justify-end gap-2.5">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setConfirmIds(null)}
              disabled={batch.isPending}
            >
              {t("messages.cancel")}
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => void confirmDelete()}
              disabled={batch.isPending}
            >
              <Trash size={15} weight="bold" aria-hidden="true" />
              {batch.isPending ? t("messages.deleting") : t("messages.delete")}
            </Button>
          </div>
        }
      />
    </Tile>
  );
}
