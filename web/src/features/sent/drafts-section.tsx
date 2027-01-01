import { Paperclip, PencilSimpleLine, Trash } from "@phosphor-icons/react";
import type { DraftRecord } from "@server/domain/types";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDeleteDraft, useDrafts } from "@/api";
import { AlertBannerCard } from "@/components/cards/alert-banner-card";
import { Dialog } from "@/components/dialogs";
import { SearchInput } from "@/components/search-input";
import { Button } from "@/components/ui/button";
import { useSidebar } from "@/components/ui/sidebar";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useToast } from "@/components/ui/toast";
import { MailActions } from "@/features/messages/mail-actions";
import { useDateFormat } from "@/lib/format";

export function DraftsSection({
  active,
  onEditDraft,
}: {
  active: boolean;
  onEditDraft: (draft: DraftRecord) => void;
}) {
  const { t } = useTranslation();
  const { isMobile } = useSidebar();
  const toast = useToast();
  const fmt = useDateFormat();
  const query = useDrafts(active);
  const del = useDeleteDraft();

  const [q, setQ] = useState("");
  const [confirmDraft, setConfirmDraft] = useState<DraftRecord | null>(null);

  const allItems = query.data?.items ?? [];
  const filteredItems = useMemo(() => {
    const keyword = q.trim().toLowerCase();
    if (!keyword) return allItems;
    return allItems.filter((d) => {
      const recipients = [...d.to, ...d.cc, ...d.bcc]
        .map((a) => `${a.name ?? ""} ${a.address}`.toLowerCase())
        .join(" ");
      return (
        d.subject.toLowerCase().includes(keyword) ||
        d.textBody.toLowerCase().includes(keyword) ||
        d.attachments.some((a) => a.filename.toLowerCase().includes(keyword)) ||
        recipients.includes(keyword)
      );
    });
  }, [allItems, q]);

  async function confirmDelete() {
    if (!confirmDraft) return;
    try {
      await del.mutateAsync({ id: confirmDraft.id });
      setConfirmDraft(null);
      if (filteredItems.length === 1) setQ("");
      toast({ title: t("outbox.draftDeletedToast"), status: "normal" });
    } catch (err) {
      toast({
        title: t("mailbox.compose.deleteDraftFailedToast", {
          message: err instanceof Error ? err.message : String(err),
        }),
        status: "error",
      });
    }
  }

  return (
    <div className="flex flex-col gap-4 pt-4">
      {allItems.length > 0 && (
        <div className="flex justify-end">
          <search className="w-full sm:max-w-[360px]">
            <form onSubmit={(e) => e.preventDefault()}>
              <SearchInput
                aria-label={t("outbox.draftSearchAria")}
                name="draftQuery"
                type="search"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder={t("outbox.draftSearchPlaceholder")}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onClear={() => setQ("")}
              />
            </form>
          </search>
        </div>
      )}

      {query.isError && (
        <AlertBannerCard
          tone="coral"
          title={t("outbox.draftLoadFailed")}
          description={query.error.message}
          actionLabel={t("common.retry")}
          onAction={() => query.refetch()}
        />
      )}

      {query.isPending ? (
        <p className="m-0 py-10 text-center text-[13.5px] text-glaze-subtle" aria-live="polite">
          {t("common.loading")}
        </p>
      ) : !allItems.length && query.isError ? null : allItems.length === 0 ||
        filteredItems.length === 0 ? (
        <div
          role="status"
          className="flex flex-col items-center gap-2 rounded-inner bg-glaze-soft px-4 py-10 text-center"
        >
          <p className="m-0 text-[14px] font-semibold text-glaze-ink">
            {allItems.length ? t("outbox.noMatchingDrafts") : t("mailbox.compose.draftsEmpty")}
          </p>
          {!allItems.length && (
            <p className="m-0 text-[13px] text-glaze-label">{t("outbox.draftHint")}</p>
          )}
        </div>
      ) : (
        <Table
          density="comfortable"
          stickyHeader
          aria-label={t("outbox.draftsTableAria")}
          data-mailbox="draft"
          className="min-w-[620px]"
        >
          <TableHeader>
            <TableRow>
              <TableHead scope="col" className="w-[220px]">
                {t("outbox.colRecipient")}
              </TableHead>
              <TableHead scope="col">{t("outbox.colDraft")}</TableHead>
              <TableHead scope="col" align="right" className="w-[148px]">
                {t("outbox.colUpdatedAt")}
              </TableHead>
              <TableHead scope="col" align="right" className="w-[152px]">
                <span className="sr-only">{t("outbox.colActions")}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredItems.map((d) => {
              const subject = d.subject || t("common.noSubject");
              const toText = d.to.map((a) => a.name || a.address).join(", ");
              return (
                <TableRow key={d.id} onClick={() => onEditDraft(d)} className="cursor-pointer">
                  <TableCell className="max-w-[220px]">
                    {toText ? (
                      <div
                        title={toText}
                        className="truncate text-[13.5px] font-medium text-glaze-ink"
                      >
                        {toText}
                      </div>
                    ) : (
                      <span className="text-[13px] italic text-glaze-subtle">
                        {t("outbox.noRecipient")}
                      </span>
                    )}
                  </TableCell>

                  <th scope="row" className="px-3.5 py-3 text-left font-normal max-w-[460px]">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        title={subject}
                        onClick={(e) => {
                          e.stopPropagation();
                          onEditDraft(d);
                        }}
                        className="min-h-7 min-w-0 flex-1 cursor-pointer truncate rounded-md text-left text-[14px] font-semibold text-glaze-ink transition-colors outline-none hover:text-glaze-active-icon focus-visible:ring-2 focus-visible:ring-glaze-accent"
                      >
                        {subject}
                      </button>
                      {d.attachments.length > 0 && (
                        <span
                          title={d.attachments.map((a) => a.filename).join(", ")}
                          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-glaze-pill px-2 py-0.5 font-glaze-mono text-[11px] font-semibold text-glaze-label"
                        >
                          <Paperclip size={12} weight="bold" aria-hidden="true" />
                          {d.attachments.length}
                        </span>
                      )}
                    </div>
                    {d.attachments.length > 0 && q.trim() && (
                      <p className="m-0 mt-1 text-xs text-glaze-muted [overflow-wrap:anywhere]">
                        {d.attachments
                          .filter((a) => a.filename.toLowerCase().includes(q.trim().toLowerCase()))
                          .map((a) => a.filename)
                          .join(", ")}
                      </p>
                    )}
                    {d.textBody && (
                      <p className="m-0 mt-0.5 line-clamp-1 text-[12.5px] font-normal text-glaze-muted">
                        {d.textBody}
                      </p>
                    )}
                  </th>

                  <TableCell
                    align="right"
                    className="whitespace-nowrap font-glaze-mono text-[12.5px] text-glaze-muted"
                  >
                    <time dateTime={d.updatedAt}>{fmt.short(d.updatedAt)}</time>
                  </TableCell>

                  <TableCell
                    align="right"
                    className="cursor-default whitespace-nowrap"
                    onClick={(e) => {
                      e.stopPropagation();
                    }}
                  >
                    {isMobile ? (
                      <MailActions
                        subject={subject}
                        pending={del.isPending}
                        items={[
                          {
                            id: "edit",
                            label: t("mailbox.compose.resumeDraft"),
                            icon: <PencilSimpleLine size={17} aria-hidden="true" />,
                            onSelect: () => onEditDraft(d),
                          },
                          {
                            id: "delete",
                            label: t("mailbox.compose.deleteDraft"),
                            icon: <Trash size={17} aria-hidden="true" />,
                            danger: true,
                            separatorBefore: true,
                            onSelect: () => setConfirmDraft(d),
                          },
                        ]}
                      />
                    ) : (
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          aria-label={`${t("mailbox.compose.resumeDraft")} · ${subject}`}
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => onEditDraft(d)}
                        >
                          <PencilSimpleLine size={14} weight="bold" aria-hidden="true" />
                          {t("mailbox.compose.resumeDraft")}
                        </Button>
                        <button
                          type="button"
                          aria-label={`${t("mailbox.compose.deleteDraft")}: ${subject}`}
                          title={t("mailbox.compose.deleteDraft")}
                          onClick={() => setConfirmDraft(d)}
                          className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full text-glaze-subtle transition-colors outline-none enabled-hover:bg-glaze-danger-bg enabled-hover:text-glaze-danger-fg focus-visible:ring-2 focus-visible:ring-glaze-accent"
                        >
                          <Trash size={15} weight="bold" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      <Dialog
        open={confirmDraft !== null}
        onOpenChange={(open) => {
          if (!open && !del.isPending) setConfirmDraft(null);
        }}
        title={t("outbox.deleteDraftConfirmTitle")}
        description={
          <>
            <strong className="mb-2 line-clamp-3 [overflow-wrap:anywhere]">
              {confirmDraft?.subject || t("common.noSubject")}
            </strong>
            {t("outbox.deleteDraftConfirmDesc")}
          </>
        }
        footer={
          <div className="flex justify-end gap-2.5">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setConfirmDraft(null)}
              disabled={del.isPending}
            >
              {t("messages.cancel")}
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => void confirmDelete()}
              disabled={del.isPending}
            >
              <Trash size={15} weight="bold" aria-hidden="true" />
              {del.isPending ? t("messages.deleting") : t("mailbox.compose.deleteDraft")}
            </Button>
          </div>
        }
      />
    </div>
  );
}
