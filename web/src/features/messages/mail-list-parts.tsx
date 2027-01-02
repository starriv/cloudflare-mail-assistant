import { CheckSquare, Star, Trash } from "@phosphor-icons/react";
import type { V1MessageSummaryDto } from "@server/api/dto";
import { cn } from "cn";
import { type ReactNode, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { TableCell, TableHead, TableRow } from "@/components/ui/table";
import { useDateFormat } from "@/lib/format";
import { MailActions } from "./mail-actions";
import type { MailTableSelection } from "./use-mail-selection";

export function MailHeading({
  label,
  count,
  hasMore,
  selection,
  className,
}: {
  label: string;
  count: number;
  hasMore: boolean;
  selection: MailTableSelection;
  className?: string;
}) {
  const { t } = useTranslation();
  const { isMobile, selecting, checkedIds, pending, onToggleAll, onToggleSelection } = selection;
  const checked = checkedIds.size;
  const selectAll = t(checked === count ? "messages.deselectAll" : "messages.selectAllAria", {
    count,
  });
  return (
    <>
      <TableHead
        scope="col"
        data-mail-selecting={selecting || undefined}
        hidden={isMobile && !selecting}
        className="w-12 px-0 text-center"
      >
        {selecting ? (
          <Checkbox
            disabled={pending}
            indeterminate={checked > 0 && checked < count}
            checked={checked === count}
            onCheckedChange={onToggleAll}
            title={selectAll}
            aria-label={selectAll}
            className="size-6 align-middle"
          />
        ) : (
          <span className="sr-only">{t("mailbox.star")}</span>
        )}
      </TableHead>
      <TableHead scope="col" className={className}>
        <div className="flex items-center justify-between gap-2 lg:justify-start">
          <span>
            {label}
            <span className="ms-2 text-xs font-normal text-glaze-muted" aria-live="polite">
              {t(hasMore ? "messages.loaded" : "messages.results", { count })}
            </span>
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-10 text-glaze-active-icon lg:h-7 lg:px-2"
            disabled={pending}
            onClick={onToggleSelection}
          >
            {t(selecting ? "messages.cancel" : "messages.select")}
          </Button>
        </div>
      </TableHead>
    </>
  );
}

export function MailRow({
  item: m,
  subject,
  contact,
  keyword,
  selection,
  selectedId,
  onToggleStar,
  onOpen,
  children,
}: {
  item: V1MessageSummaryDto;
  subject: string;
  contact: string;
  keyword: string;
  selection: MailTableSelection;
  selectedId?: string;
  onToggleStar: (id: string, nextStarred: boolean) => void;
  onOpen: (id: string) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const fmt = useDateFormat();
  const { isMobile, selecting, checkedIds, pending, onToggleCheck, onDeleteOne } = selection;
  const checkbox = useRef<HTMLSpanElement>(null);
  const checked = checkedIds.has(m.id);
  const starLabel = t(m.isStarred ? "mailbox.unstar" : "mailbox.star");
  const toggleStar = () => onToggleStar(m.id, !m.isStarred);
  return (
    <TableRow
      data-unread={!m.isRead || undefined}
      data-state={m.id === selectedId || checked ? "selected" : undefined}
      onClick={(event) => {
        // Menu items live in a portal, but their clicks still bubble through React.
        if (!event.currentTarget.contains(event.target as Node)) return;
        if (selecting) onToggleCheck(m.id, event.shiftKey);
        else onOpen(m.id);
      }}
      aria-disabled={(selecting && pending) || undefined}
      className={cn(
        selecting && pending ? "cursor-wait" : "cursor-pointer",
        selecting && "select-none",
      )}
    >
      <TableCell
        hidden={isMobile && !selecting}
        className="w-12 cursor-default px-0"
        onClick={(e) => e.stopPropagation()}
      >
        {(!isMobile || selecting) && (
          <div className="flex items-center justify-center lg:h-8">
            {selecting ? (
              <Checkbox
                ref={checkbox}
                checked={checked}
                disabled={pending}
                title={t("messages.rangeHint")}
                onMouseDown={(event) => {
                  if (event.shiftKey) {
                    event.preventDefault();
                    event.currentTarget.focus({ preventScroll: true });
                  }
                }}
                onCheckedChange={(_, details) =>
                  onToggleCheck(
                    m.id,
                    "shiftKey" in details.event && Boolean(details.event.shiftKey),
                  )
                }
                aria-label={t("messages.selectRowAria", { subject })}
                className="size-6 align-middle"
              />
            ) : (
              <button
                type="button"
                aria-label={`${starLabel} · ${subject}`}
                aria-pressed={m.isStarred}
                title={starLabel}
                disabled={pending}
                onClick={toggleStar}
                className={cn(
                  "inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors outline-none enabled-hover:bg-glaze-soft-hover focus-visible:ring-2 focus-visible:ring-glaze-accent",
                  m.isStarred
                    ? "text-amber-500 enabled-hover:text-amber-600"
                    : "text-glaze-subtle enabled-hover:text-glaze-ink",
                )}
              >
                <Star size={15} weight={m.isStarred ? "fill" : "bold"} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </TableCell>
      {(isMobile || m.direction === "outbound") && (
        <TableCell className="max-w-[220px]">
          <div className="flex items-center gap-1.5">
            {isMobile && m.isStarred && (
              <Star
                size={15}
                weight="fill"
                className="shrink-0 text-amber-500"
                aria-label={t("mailbox.views.starred")}
              />
            )}
            <span title={contact} className="truncate text-[13.5px] font-medium text-glaze-ink">
              {m.direction === "inbound" && m.fromName ? (
                <>
                  <MailMatch text={m.fromName} keyword={keyword} />
                  <span className="ms-1.5 text-xs font-normal text-glaze-muted">
                    <MailMatch text={m.fromAddress} keyword={keyword} />
                  </span>
                </>
              ) : (
                <MailMatch text={contact} keyword={keyword} />
              )}
            </span>
          </div>
        </TableCell>
      )}
      {children}
      <TableCell
        align="right"
        className="whitespace-nowrap font-glaze-mono text-[12.5px] text-glaze-muted"
      >
        <time title={fmt.full(m.receivedAt)} dateTime={m.receivedAt}>
          {fmt.short(m.receivedAt)}
        </time>
      </TableCell>
      <TableCell
        align="right"
        hidden={isMobile && selecting}
        className={cn("w-12 pl-0", !selecting && "cursor-default")}
        onClick={(e) => {
          if (!selecting) e.stopPropagation();
        }}
      >
        {!selecting &&
          (isMobile ? (
            <MailActions
              subject={subject}
              pending={pending}
              items={[
                {
                  id: "select",
                  label: t("messages.select"),
                  icon: <CheckSquare size={17} aria-hidden="true" />,
                  onSelect: () => {
                    onToggleCheck(m.id, false);
                    // The menu trigger unmounts when selection starts.
                    requestAnimationFrame(() => checkbox.current?.focus({ preventScroll: true }));
                  },
                },
                {
                  id: "star",
                  label: starLabel,
                  icon: (
                    <Star size={17} weight={m.isStarred ? "fill" : "regular"} aria-hidden="true" />
                  ),
                  onSelect: toggleStar,
                },
                {
                  id: "delete",
                  label: t("messages.delete"),
                  icon: <Trash size={17} aria-hidden="true" />,
                  danger: true,
                  separatorBefore: true,
                  onSelect: () => onDeleteOne(m),
                },
              ]}
            />
          ) : (
            <button
              type="button"
              aria-label={`${t("messages.delete")}: ${subject}`}
              title={t("messages.delete")}
              disabled={pending}
              onClick={() => onDeleteOne(m)}
              className="mail-row-delete inline-flex size-8 cursor-pointer items-center justify-center rounded-full text-glaze-subtle transition-[background-color,color,opacity] outline-none enabled-hover:bg-glaze-danger-bg enabled-hover:text-glaze-danger-fg focus-visible:ring-2 focus-visible:ring-glaze-accent"
            >
              <Trash size={15} weight="bold" aria-hidden="true" />
            </button>
          ))}
      </TableCell>
    </TableRow>
  );
}

export function MailMatch({ text, keyword }: { text: string; keyword: string }) {
  if (!keyword) return text;
  const index = text.toLowerCase().indexOf(keyword.toLowerCase());
  if (index < 0) return text;
  const end = index + keyword.length;
  return (
    <>
      {text.slice(0, index)}
      <mark className="rounded-sm bg-glaze-lemon-100 text-glaze-lemon-700">
        {text.slice(index, end)}
      </mark>
      {text.slice(end)}
    </>
  );
}
