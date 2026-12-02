import { Paperclip, Star, Trash } from "@phosphor-icons/react";
import type { V1MessageSummaryDto } from "@server/api/dto";
import { cn } from "cn";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { HueTag } from "@/components/ui/hue-tag";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHead,
} from "@/components/ui/table";
import { useDateFormat } from "@/lib/format";

export function SentTable({
  items,
  selectedId,
  checkedIds,
  onToggleCheck,
  onToggleAll,
  onToggleStar,
  onDeleteOne,
  onOpen,
}: {
  items: V1MessageSummaryDto[];
  selectedId?: string;
  checkedIds: ReadonlySet<string>;
  onToggleCheck: (id: string) => void;
  onToggleAll: () => void;
  onToggleStar: (id: string, nextStarred: boolean) => void;
  onDeleteOne: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  const { t } = useTranslation();
  const fmt = useDateFormat();
  const headerCheckRef = useRef<HTMLInputElement>(null);
  const checkedCount = items.reduce((n, m) => n + (checkedIds.has(m.id) ? 1 : 0), 0);
  const allChecked = items.length > 0 && checkedCount === items.length;
  const someChecked = checkedCount > 0 && !allChecked;

  useEffect(() => {
    if (headerCheckRef.current) headerCheckRef.current.indeterminate = someChecked;
  }, [someChecked]);

  return (
    <Table
      density="comfortable"
      stickyHeader
      regionLabel={t("outbox.sentTableAria")}
      className="min-w-[640px]"
    >
      <TableHeader>
        <TableRow>
          <TableHead scope="col" sticky className="w-16 pr-0">
            <input
              ref={headerCheckRef}
              type="checkbox"
              checked={allChecked}
              onChange={onToggleAll}
              aria-label={t("messages.selectAllAria")}
              className="h-4 w-4 cursor-pointer rounded border-glaze-line accent-glaze-accent"
            />
          </TableHead>
          <TableHead scope="col" sticky className="w-[220px]">
            {t("outbox.colRecipient")}
          </TableHead>
          <TableHead scope="col" sticky>
            {t("outbox.colSubject")}
          </TableHead>
          <TableHead scope="col" align="right" sticky className="w-[148px]">
            {t("outbox.colSentAt")}
          </TableHead>
          <TableHead scope="col" align="right" sticky className="w-11 pl-0">
            <span className="sr-only">{t("messages.delete")}</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((m) => {
          const subject = m.subject || t("common.noSubject");
          const checked = checkedIds.has(m.id);

          return (
            <TableRow
              key={m.id}
              interactive
              selected={m.id === selectedId || checked}
              onClick={() => onOpen(m.id)}
              className="group"
            >
              <TableCell
                className="w-16 pr-0"
                onClick={(e) => {
                  e.stopPropagation();
                }}
              >
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggleCheck(m.id)}
                    aria-label={t("messages.selectRowAria", { subject })}
                    className="h-4 w-4 cursor-pointer rounded border-glaze-line accent-glaze-accent"
                  />
                  <button
                    type="button"
                    aria-label={m.isStarred ? t("mailbox.unstar") : t("mailbox.star")}
                    aria-pressed={m.isStarred}
                    onClick={() => onToggleStar(m.id, !m.isStarred)}
                    className={cn(
                      "inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full transition-colors outline-none focus-visible:ring-2 focus-visible:ring-glaze-accent",
                      m.isStarred
                        ? "text-amber-500 hover:text-amber-600"
                        : "text-glaze-subtle opacity-60 hover:text-glaze-ink hover:opacity-100 group-hover:opacity-100",
                    )}
                  >
                    <Star size={15} weight={m.isStarred ? "fill" : "bold"} aria-hidden="true" />
                  </button>
                </div>
              </TableCell>

              <TableCell className="max-w-[220px]">
                <div
                  title={m.toAddress}
                  className="truncate text-[13.5px] font-medium text-glaze-ink"
                >
                  {m.toAddress}
                </div>
              </TableCell>

              <TableRowHead className="max-w-[480px]">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    title={subject}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpen(m.id);
                    }}
                    className="min-w-0 cursor-pointer truncate rounded-md text-left text-[14px] font-semibold text-glaze-ink transition-colors outline-none hover:text-glaze-active-icon focus-visible:ring-2 focus-visible:ring-glaze-accent"
                  >
                    {subject}
                  </button>
                  {m.hasAttachments && (
                    <Paperclip
                      size={13.5}
                      weight="bold"
                      className="shrink-0 text-glaze-subtle"
                      aria-hidden="true"
                    />
                  )}
                  {m.archivedAt && (
                    <HueTag tone="neutral" size="xs" className="shrink-0">
                      {t("mailbox.views.archived")}
                    </HueTag>
                  )}
                </div>
                {m.snippet && (
                  <p className="m-0 mt-0.5 line-clamp-1 text-[12.5px] font-normal text-glaze-muted">
                    {m.snippet}
                  </p>
                )}
              </TableRowHead>

              <TableCell
                align="right"
                className="whitespace-nowrap font-glaze-mono text-[12.5px] text-glaze-muted"
              >
                <time dateTime={m.receivedAt}>{fmt.short(m.receivedAt)}</time>
              </TableCell>

              <TableCell
                align="right"
                className="w-11 pl-0"
                onClick={(e) => {
                  e.stopPropagation();
                }}
              >
                <button
                  type="button"
                  aria-label={`${t("messages.delete")}: ${subject}`}
                  title={t("messages.delete")}
                  onClick={() => onDeleteOne(m.id)}
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-glaze-subtle opacity-70 transition-colors outline-none hover:bg-glaze-danger-bg hover:text-glaze-danger-fg hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-glaze-accent group-hover:opacity-100"
                >
                  <Trash size={15} weight="bold" aria-hidden="true" />
                </button>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
