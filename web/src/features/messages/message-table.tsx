import { Trash } from "@phosphor-icons/react";
import type { ListItemDto } from "@server/dashboard/contract";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { HueTag } from "@/components/ui/hue-tag";
import { StatusPill } from "@/components/ui/status-pill";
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
import { ACTION_STATUS, actionLabel, categoryHue } from "@/lib/labels";

export const senderOf = (m: Pick<ListItemDto, "fromName" | "fromAddress">) =>
  m.fromName ? `${m.fromName} <${m.fromAddress}>` : m.fromAddress;

export function MessageTable({
  items,
  selectedId,
  checkedIds,
  onToggleCheck,
  onToggleAll,
  onDeleteOne,
  onOpen,
}: {
  items: ListItemDto[];
  selectedId?: string;
  checkedIds: ReadonlySet<string>;
  onToggleCheck: (id: string) => void;
  onToggleAll: () => void;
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
      regionLabel={t("messages.tableAria")}
      className="min-w-[640px]"
    >
      <TableHeader>
        <TableRow>
          <TableHead scope="col" sticky className="w-10 pr-0">
            <input
              ref={headerCheckRef}
              type="checkbox"
              checked={allChecked}
              onChange={onToggleAll}
              aria-label={t("messages.selectAllAria")}
              className="h-4 w-4 cursor-pointer rounded border-glaze-line accent-glaze-accent"
            />
          </TableHead>
          <TableHead scope="col" sticky>
            {t("messages.colMail")}
          </TableHead>
          <TableHead scope="col" sticky>
            {t("messages.colCategory")}
          </TableHead>
          <TableHead scope="col" sticky>
            {t("messages.colOutcome")}
          </TableHead>
          <TableHead scope="col" align="right" sticky>
            {t("messages.colTime")}
          </TableHead>
          <TableHead scope="col" align="right" sticky className="w-11 pl-0">
            <span className="sr-only">{t("messages.delete")}</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((m) => {
          const subject = m.subject || t("common.noSubject");
          const sender = senderOf(m);
          const dmarcFailed = m.dmarc === "fail" || m.dmarc === "softfail";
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
                className="w-10 pr-0"
                onClick={(e) => {
                  e.stopPropagation();
                }}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => onToggleCheck(m.id)}
                  aria-label={t("messages.selectRowAria", { subject })}
                  className="h-4 w-4 cursor-pointer rounded border-glaze-line accent-glaze-accent"
                />
              </TableCell>
              <TableRowHead className="max-w-[440px]">
                <div className="flex items-center gap-2">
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
                  {m.escalated && (
                    <HueTag hue="periwinkle" tone="neutral" size="xs" className="shrink-0">
                      {t("messages.reviewedBadge")}
                    </HueTag>
                  )}
                  {dmarcFailed && (
                    <HueTag hue="coral" size="xs" className="shrink-0">
                      {t("messages.dmarcWarn")}
                    </HueTag>
                  )}
                </div>
                <div title={sender} className="mt-0.5 truncate text-[12px] text-glaze-subtle">
                  {sender}
                </div>
              </TableRowHead>
              <TableCell className="whitespace-nowrap">
                {m.category ? (
                  <HueTag hue={categoryHue(m.category)} size="sm">
                    {t(`domain.categories.${m.category}`)}
                  </HueTag>
                ) : (
                  <span className="text-[12.5px] text-glaze-subtle">
                    {t("domain.categories.unclassified")}
                  </span>
                )}
              </TableCell>
              <TableCell className="whitespace-nowrap">
                <StatusPill status={ACTION_STATUS[m.action]} size="sm">
                  {actionLabel(m.action)}
                </StatusPill>
              </TableCell>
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
