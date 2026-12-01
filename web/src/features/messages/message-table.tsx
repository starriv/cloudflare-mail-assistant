import type { ListItemDto } from "@server/dashboard/contract";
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
  onOpen,
}: {
  items: ListItemDto[];
  selectedId?: string;
  onOpen: (id: string) => void;
}) {
  const { t } = useTranslation();
  const fmt = useDateFormat();
  return (
    <Table
      density="comfortable"
      stickyHeader
      regionLabel={t("messages.tableAria")}
      className="min-w-[600px]"
    >
      <TableHeader>
        <TableRow>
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
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((m) => {
          const subject = m.subject || t("common.noSubject");
          const sender = senderOf(m);
          const dmarcFailed = m.dmarc === "fail" || m.dmarc === "softfail";
          return (
            <TableRow
              key={m.id}
              interactive
              selected={m.id === selectedId}
              onClick={() => onOpen(m.id)}
            >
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
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
