import { Copy, Paperclip, Star, Trash } from "@phosphor-icons/react";
import type { V1MessageSummaryDto } from "@server/api/dto";
import { cn } from "cn";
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
import { categoryHue, STORED_ACTION_STATUS, storedActionLabel } from "@/lib/labels";

export const senderOf = (m: { fromName: string | null; fromAddress: string }) =>
  m.fromName ? `${m.fromName} <${m.fromAddress}>` : m.fromAddress;

export function MessageTable({
  items,
  selectedId,
  checkedIds,
  onToggleCheck,
  onToggleAll,
  onToggleStar,
  onCopyValue,
  onDeleteOne,
  onOpen,
}: {
  items: V1MessageSummaryDto[];
  selectedId?: string;
  checkedIds: ReadonlySet<string>;
  onToggleCheck: (id: string) => void;
  onToggleAll: () => void;
  onToggleStar: (id: string, nextStarred: boolean) => void;
  onCopyValue: (label: string, value: string) => void;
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
      className="min-w-[680px]"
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
          const counterparty =
            m.direction === "outbound" ? t("mailbox.toPrefix", { to: m.toAddress }) : senderOf(m);
          const dmarcFailed =
            m.direction === "inbound" && (m.dmarc === "fail" || m.dmarc === "softfail");
          const checked = checkedIds.has(m.id);
          const unread = m.direction === "inbound" && !m.isRead;
          const preview = m.summary || m.snippet;

          const chips: [string, string | undefined][] = [
            [t("messages.detail.otp"), m.keyInfo.verificationCode],
            [t("messages.detail.amount"), m.keyInfo.amount],
            [t("messages.detail.deadline"), m.keyInfo.deadline],
            [t("messages.detail.tracking"), m.keyInfo.trackingNumber],
          ];
          const activeChips = chips.filter((c): c is [string, string] => Boolean(c[1]));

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

              <TableRowHead className="max-w-[460px]">
                <div className="flex items-center gap-1.5">
                  {unread && (
                    <span
                      className="h-2 w-2 shrink-0 rounded-full bg-glaze-active-icon"
                      aria-hidden="true"
                    />
                  )}
                  <button
                    type="button"
                    title={subject}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpen(m.id);
                    }}
                    className={cn(
                      "min-w-0 cursor-pointer truncate rounded-md text-left text-[14px] transition-colors outline-none hover:text-glaze-active-icon focus-visible:ring-2 focus-visible:ring-glaze-accent",
                      unread ? "font-bold text-glaze-ink" : "font-medium text-glaze-ink/90",
                    )}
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
                  {m.direction === "outbound" && (
                    <HueTag hue="mint" size="xs" className="shrink-0">
                      {t("mailbox.sentBadge")}
                    </HueTag>
                  )}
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

                <div title={counterparty} className="mt-0.5 truncate text-[12px] text-glaze-subtle">
                  {counterparty}
                </div>

                {preview && (
                  <p className="m-0 mt-1 line-clamp-1 text-[12.5px] text-glaze-muted">{preview}</p>
                )}

                {activeChips.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {activeChips.map(([label, value]) => (
                      <button
                        key={label}
                        type="button"
                        title={`${t("common.copy")} ${label}: ${value}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onCopyValue(label, value);
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-glaze-active-bg px-2.5 py-0.5 font-glaze-mono text-[11.5px] font-semibold text-glaze-active-fg transition-colors hover:brightness-95 focus-visible:ring-2 focus-visible:ring-glaze-accent"
                      >
                        <span className="font-sans text-[11px] font-medium text-glaze-active-icon">
                          {label}
                        </span>
                        <span>{value}</span>
                        <Copy size={11} weight="bold" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                )}
              </TableRowHead>

              <TableCell className="whitespace-nowrap">
                {m.category ? (
                  <HueTag hue={categoryHue(m.category)} size="sm">
                    {t(`domain.categories.${m.category}`)}
                  </HueTag>
                ) : (
                  <span className="text-[12.5px] text-glaze-subtle">
                    {m.direction === "outbound"
                      ? t("domain.actions.sent")
                      : t("domain.categories.unclassified")}
                  </span>
                )}
              </TableCell>

              <TableCell className="whitespace-nowrap">
                <StatusPill status={STORED_ACTION_STATUS[m.action]} size="sm">
                  {storedActionLabel(m.action)}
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
