import { Archive, MagnifyingGlass, PencilSimpleLine, Trash, X } from "@phosphor-icons/react";
import { type BatchOp, OUTBOUND_MAILBOX_VIEWS } from "@server/api/contract";
import { cn } from "cn";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useBatchMessages, useMailboxMessages, usePatchMessage } from "@/api";
import { AlertBannerCard } from "@/components/cards/alert-banner-card";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { PRESS_CLASS } from "@/lib/motion";
import { hasActiveOutboxFilters, type OutboxFilters, type OutboxViewState } from "@/lib/url-state";
import { SentTable } from "./sent-table";

export function SentSection({
  filters,
  selectedId,
  active,
  onChange,
  onOpen,
  onCompose,
  onDeleted,
}: {
  filters: OutboxFilters;
  selectedId: string;
  active: boolean;
  onChange: (patch: Partial<OutboxViewState>, opts?: { replace?: boolean }) => void;
  onOpen: (id: string) => void;
  onCompose: () => void;
  onDeleted?: (ids: string[]) => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const query = useMailboxMessages(
    {
      view: filters.view,
      direction: "outbound",
      q: filters.q,
    },
    active,
  );
  const batch = useBatchMessages();
  const patch = usePatchMessage();

  const [q, setQ] = useState(filters.q);
  useEffect(() => setQ(filters.q), [filters.q]);
  useEffect(() => {
    const next = q.trim();
    if (next === filters.q) return;
    const tId = setTimeout(() => onChange({ q: next }, { replace: true }), 300);
    return () => clearTimeout(tId);
  }, [q, filters.q, onChange]);

  const items = useMemo(() => query.data?.pages.flatMap((p) => p.items) ?? [], [query.data]);
  const filtered = hasActiveOutboxFilters(filters);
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
    <div className="flex flex-col gap-4 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <nav
          aria-label={t("outbox.viewsAria")}
          className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
        >
          {OUTBOUND_MAILBOX_VIEWS.map((v) => {
            const isCurrent = filters.view === v;
            return (
              <button
                key={v}
                type="button"
                aria-pressed={isCurrent}
                onClick={() => onChange({ view: v })}
                className={cn(
                  "inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-glaze-accent forced-colors:aria-[pressed=true]:outline-2",
                  PRESS_CLASS,
                  isCurrent
                    ? "bg-glaze-active-bg text-glaze-active-fg"
                    : "bg-glaze-pill text-glaze-label hover:bg-glaze-line/70 hover:text-glaze-ink",
                )}
              >
                <span>{t(`outbox.views.${v}`)}</span>
              </button>
            );
          })}
        </nav>

        <search className="min-w-[220px] flex-1 basis-[260px] sm:max-w-[360px]">
          <form method="get" action="/dashboard/sent" onSubmit={(e) => e.preventDefault()}>
            <Input
              aria-label={t("outbox.searchAria")}
              name="q"
              type="search"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder={t("outbox.searchPlaceholder")}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              leadingIcon={
                <MagnifyingGlass size={16} weight="bold" className="text-glaze-subtle" />
              }
              trailingElement={
                q ? (
                  <button
                    type="button"
                    aria-label={t("messages.clearSearch")}
                    onClick={() => {
                      setQ("");
                      onChange({ q: "" }, { replace: true });
                    }}
                    className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-glaze-subtle hover:bg-glaze-line hover:text-glaze-ink"
                  >
                    <X size={13} weight="bold" />
                  </button>
                ) : undefined
              }
            />
          </form>
        </search>
      </div>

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
          title={t("outbox.loadFailed")}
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
        <div className="flex flex-col items-center gap-3 rounded-inner bg-glaze-soft py-12 text-center text-glaze-muted">
          <p className="m-0 text-[14px] font-medium">
            {filtered
              ? t("messages.emptyFiltered")
              : filters.view === "sent"
                ? t("outbox.emptySent")
                : t("mailbox.emptyView")}
          </p>
          {filtered ? (
            <Button type="button" variant="secondary" size="sm" onClick={() => onChange({ q: "" })}>
              {t("messages.clearFilters")}
            </Button>
          ) : filters.view === "sent" ? (
            <Button type="button" variant="primary" size="sm" onClick={onCompose}>
              <PencilSimpleLine size={15} weight="bold" aria-hidden="true" />
              {t("outbox.composeFirstBtn")}
            </Button>
          ) : (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => onChange({ view: "sent" })}
            >
              {t("outbox.views.sent")}
            </Button>
          )}
        </div>
      ) : (
        <div
          className={cn("transition-opacity duration-150", stale && "opacity-60")}
          aria-busy={stale}
        >
          <SentTable
            items={items}
            selectedId={selectedId}
            checkedIds={checkedIds}
            onToggleCheck={toggleCheck}
            onToggleAll={toggleAll}
            onToggleStar={handleToggleStar}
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
    </div>
  );
}
