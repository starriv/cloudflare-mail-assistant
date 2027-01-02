import { Clock, Copy, Paperclip } from "@phosphor-icons/react";
import type { V1MessageSummaryDto } from "@server/api/dto";
import { activeSnooze } from "@server/domain/message-state";
import type { Action } from "@server/domain/types";
import { cn } from "cn";
import { useTranslation } from "react-i18next";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { HueTag } from "@/components/ui/hue-tag";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { MailHeading, MailMatch, MailRow } from "@/features/messages/mail-list-parts";
import type { MailTableSelection } from "@/features/messages/use-mail-selection";
import { useDateFormat } from "@/lib/format";
import type { MailboxFilters } from "@/lib/url-state";
import { FollowUpControl, type FollowUpProps } from "./follow-up";
import { MailCategory, MailOutcome } from "./mail-classification";

export const senderOf = (m: { fromName: string | null; fromAddress: string }) =>
  m.fromName ? `${m.fromName} <${m.fromAddress}>` : m.fromAddress;

const SENDER_HUES = ["sky", "peach", "lilac", "mint", "periwinkle", "rose", "aqua"] as const;

// Keep the same sender recognizable across messages without contacting an avatar service.
function SenderAvatar({
  address,
  name,
  unread,
}: {
  address: string;
  name: string | null;
  unread: boolean;
}) {
  let color = 0;
  for (const letter of address.toLowerCase()) {
    color = (color * 31 + letter.charCodeAt(0)) % SENDER_HUES.length;
  }
  const label = name?.trim() || address.split("@")[0] || "";
  const initials =
    label
      .match(/\p{L}[\p{L}\p{M}]*|\d+/gu)
      ?.slice(0, 2)
      .map((word) => Array.from(word)[0])
      .join("")
      .toUpperCase() || "?";
  return (
    <span aria-hidden="true" className="relative flex shrink-0">
      <Avatar hue={SENDER_HUES[color]} className="size-9">
        <AvatarFallback>{initials}</AvatarFallback>
      </Avatar>
      {unread && (
        <span className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-glaze-active-icon ring-2 ring-glaze-card" />
      )}
    </span>
  );
}

const VIEW_ACTION: Partial<Record<MailboxFilters["view"], Action>> = {
  focus: "forward",
  inbox: "inbox",
  quarantine: "quarantine",
};

export function MessageTable({
  items,
  now = Date.now(),
  filters,
  hasMore,
  onCategory,
  onFollowUp,
  pendingFollowUpIds,
  selectedId,
  selection,
  onToggleStar,
  onCopyValue,
  onOpen,
}: {
  filters: Pick<MailboxFilters, "q" | "category" | "view" | "outcome">;
  hasMore: boolean;
  onFollowUp: FollowUpProps["onChange"];
  pendingFollowUpIds?: ReadonlySet<string>;
  onCategory: (value: MailboxFilters["category"]) => void;
  items: V1MessageSummaryDto[];
  now?: number;
  selectedId?: string;
  selection: MailTableSelection;
  onToggleStar: (id: string, nextStarred: boolean) => void;
  onCopyValue: (label: string, value: string) => void;
  onOpen: (id: string) => void;
}) {
  const { t } = useTranslation();
  const fmt = useDateFormat();
  const { isMobile, selecting } = selection;
  const { q: keyword, category, view, outcome } = filters;
  // Only omit an outcome already stated by the view or filter. A mixed view can
  // still contain other outcomes on the next page, even if this page is uniform.
  const impliedAction = outcome || VIEW_ACTION[view];
  const showOutcome = !impliedAction || items.some((m) => m.action !== impliedAction);
  return (
    <Table
      density="comfortable"
      stickyHeader
      aria-label={t("messages.tableAria")}
      data-mailbox="inbox"
      className="min-w-[680px]"
    >
      <TableHeader>
        <TableRow>
          <MailHeading
            label={isMobile ? t("messages.colMail") : t("messages.detail.from")}
            count={items.length}
            hasMore={hasMore}
            selection={selection}
          />
          <TableHead scope="col">{t("outbox.colSubject")}</TableHead>
          {!isMobile && (
            <TableHead scope="col" data-mail-category="">
              {t("messages.colCategory")}
            </TableHead>
          )}
          {!isMobile && (
            <TableHead scope="col" data-mail-follow-up="">
              {t("mailbox.followUp.label")}
            </TableHead>
          )}
          <TableHead scope="col" align="right">
            {t("messages.colTime")}
          </TableHead>
          <TableHead scope="col" align="right" hidden={isMobile && selecting} className="w-12 pl-0">
            {!selecting && (
              <span className="sr-only">
                {t(isMobile ? "messages.actions" : "messages.delete")}
              </span>
            )}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((m) => {
          const subject = m.subject.trim() || t("common.noSubject");
          const counterparty = senderOf(m);
          const senderName = m.fromName?.trim();
          const dmarcFailed = m.dmarc === "fail" || m.dmarc === "softfail";
          const unread = !m.isRead;
          const preview =
            keyword && m.snippet?.toLowerCase().includes(keyword.toLowerCase())
              ? m.snippet
              : m.summary || m.snippet;
          const categoryValue = m.category ?? "unclassified";
          const categoryLabel = t(`domain.categories.${categoryValue}`);
          const categoryAction = t(
            category === categoryValue ? "messages.removeCategory" : "messages.filterByCategory",
            { category: categoryLabel },
          );

          const categoryButton = (
            <button
              type="button"
              className="inline-flex min-h-8 max-w-full cursor-pointer items-center rounded-item px-1.5 text-left text-[12.5px] transition-colors outline-none enabled-hover:bg-glaze-soft-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-glaze-accent aria-pressed:bg-glaze-active-bg aria-pressed:enabled-hover:bg-glaze-accent-500/25 lg:-mx-1.5 lg:max-w-[calc(100%+0.75rem)]"
              disabled={selecting}
              title={categoryAction}
              aria-label={categoryAction}
              aria-pressed={category === categoryValue}
              onClick={(e) => {
                e.stopPropagation();
                onCategory(category === categoryValue ? "" : categoryValue);
              }}
            >
              <MailCategory category={m.category} withIcon={!isMobile} />
            </button>
          );

          const followUp = (
            <FollowUpControl
              message={m}
              disabled={pendingFollowUpIds?.has(m.id)}
              selecting={selecting}
              onChange={onFollowUp}
            />
          );

          const chips: [string, string | undefined][] = [
            [t("messages.detail.otp"), m.keyInfo.verificationCode],
            [t("messages.detail.amount"), m.keyInfo.amount],
            [t("messages.detail.deadline"), m.keyInfo.deadline],
            [t("messages.detail.tracking"), m.keyInfo.trackingNumber],
          ];
          const showArchived = m.archivedAt && view !== "archived";
          const snooze = activeSnooze(m, now);
          const activeChips = chips.filter((c): c is [string, string] => Boolean(c[1]));

          const extras = (showArchived || snooze || dmarcFailed || activeChips.length > 0) && (
            <div className="flex max-w-full flex-wrap items-center gap-2 font-normal lg:gap-1.5">
              {showArchived && (
                <span className="text-xs text-glaze-muted">{t("mailbox.views.archived")}</span>
              )}
              {snooze && (
                <time
                  dateTime={snooze}
                  className="inline-flex items-center gap-1 text-xs text-glaze-muted"
                >
                  <Clock size={14} aria-hidden="true" />
                  {t("mailbox.snooze.untilBadge", { time: fmt.short(snooze) })}
                </time>
              )}
              {dmarcFailed && (
                <HueTag hue="coral" size="xs" className="max-w-full whitespace-normal">
                  {t("messages.dmarcWarn")}
                </HueTag>
              )}
              {activeChips.map(([label, value]) => (
                <button
                  key={label}
                  type="button"
                  disabled={selecting}
                  aria-label={`${t("common.copy")} ${label} ${value}`}
                  title={`${t("common.copy")} ${label}: ${value}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onCopyValue(label, value);
                  }}
                  className="inline-flex min-h-7 max-w-full cursor-pointer items-center gap-1 rounded-full bg-glaze-active-bg px-2.5 py-0.5 font-glaze-mono text-[11.5px] font-semibold text-glaze-active-fg transition-colors outline-none enabled-hover:bg-glaze-accent-500/25 focus-visible:ring-2 focus-visible:ring-glaze-accent lg:min-h-6 lg:rounded-lg lg:px-2 lg:text-xs lg:text-glaze-active-icon"
                >
                  {(isMobile || label !== categoryLabel) && (
                    <span className="shrink-0 font-sans text-[11px] font-medium">{label}</span>
                  )}{" "}
                  <span className="truncate">{value}</span>
                  <Copy className="shrink-0" size={12} weight="bold" aria-hidden="true" />
                </button>
              ))}
            </div>
          );

          return (
            <MailRow
              key={m.id}
              item={m}
              subject={subject}
              contact={counterparty}
              keyword={keyword}
              selection={selection}
              selectedId={selectedId}
              onToggleStar={onToggleStar}
              onOpen={onOpen}
            >
              {!isMobile && (
                <TableCell data-mail-sender="">
                  <div title={counterparty} className="flex min-w-0 items-center gap-3">
                    <SenderAvatar name={m.fromName} address={m.fromAddress} unread={unread} />
                    <div className="mail-sender-info min-w-0">
                      <div
                        className={cn(
                          "truncate text-[14px] text-glaze-ink",
                          unread ? "font-bold" : "font-medium",
                        )}
                      >
                        <MailMatch text={senderName || m.fromAddress} keyword={keyword} />
                      </div>
                      {senderName && senderName !== m.fromAddress && (
                        <div className="mt-1 truncate text-xs text-glaze-muted">
                          <MailMatch text={m.fromAddress} keyword={keyword} />
                        </div>
                      )}
                    </div>
                  </div>
                </TableCell>
              )}
              <th
                scope="row"
                className="px-3.5 py-3 text-left font-normal [overflow-wrap:anywhere]"
              >
                <div className="flex items-center gap-1.5 lg:w-fit lg:max-w-full lg:flex-wrap lg:gap-x-2.5">
                  {isMobile && unread && (
                    <span
                      className="h-2 w-2 shrink-0 rounded-full bg-glaze-active-icon"
                      aria-hidden="true"
                    />
                  )}
                  <button
                    type="button"
                    data-mail-subject=""
                    title={subject}
                    aria-label={[
                      unread && t("mailbox.unread"),
                      subject,
                      m.hasAttachments && t("mailbox.hasAttachments"),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    aria-pressed={selecting ? selection.checkedIds.has(m.id) : undefined}
                    disabled={selecting && selection.pending}
                    className={cn(
                      "min-h-7 min-w-0 flex-1 cursor-pointer truncate rounded-md text-left text-[14px] transition-colors outline-none enabled-hover:text-glaze-active-icon focus-visible:ring-2 focus-visible:ring-glaze-accent lg:min-h-6 lg:basis-24 lg:text-[14.5px]",
                      unread ? "font-bold text-glaze-ink" : "font-medium text-glaze-ink/90",
                    )}
                  >
                    <MailMatch text={subject} keyword={keyword} />
                  </button>
                  {m.hasAttachments && (
                    <Paperclip
                      size={13.5}
                      weight="bold"
                      className="shrink-0 text-glaze-subtle"
                      aria-hidden="true"
                    />
                  )}
                  {!isMobile && extras}
                </div>

                {isMobile ? (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] font-normal text-glaze-muted">
                    <span className="inline-flex min-w-0 flex-wrap items-center gap-1">
                      {categoryButton}
                      {showOutcome && (
                        <>
                          <span aria-hidden="true">·</span>
                          <MailOutcome action={m.action} />
                        </>
                      )}
                    </span>
                    <span className="ms-auto">{followUp}</span>
                    {preview && (
                      <p className="m-0 min-w-0 basis-full pb-0.5">
                        <span className="block truncate">
                          <MailMatch text={preview} keyword={keyword} />
                        </span>
                      </p>
                    )}
                  </div>
                ) : (
                  preview && (
                    <p className="m-0 mt-0.5 truncate text-[13px] text-glaze-muted">
                      <MailMatch text={preview} keyword={keyword} />
                    </p>
                  )
                )}

                {isMobile && extras}
              </th>

              {!isMobile && (
                <>
                  <TableCell data-mail-category="">
                    <div className="flex flex-col items-start text-xs">
                      {categoryButton}
                      {showOutcome && <MailOutcome action={m.action} />}
                    </div>
                  </TableCell>
                  <TableCell data-mail-follow-up="">{followUp}</TableCell>
                </>
              )}
            </MailRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
