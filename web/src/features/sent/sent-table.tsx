import { Paperclip } from "@phosphor-icons/react";
import type { V1MessageSummaryDto } from "@server/api/dto";
import { useTranslation } from "react-i18next";
import { HueTag } from "@/components/ui/hue-tag";
import { Table, TableBody, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { MailHeading, MailMatch, MailRow } from "@/features/messages/mail-list-parts";
import type { MailTableSelection } from "@/features/messages/use-mail-selection";

export function SentTable({
  items,
  keyword,
  hasMore,
  selectedId,
  selection,
  onToggleStar,
  onOpen,
}: {
  keyword: string;
  hasMore: boolean;
  items: V1MessageSummaryDto[];
  selectedId?: string;
  selection: MailTableSelection;
  onToggleStar: (id: string, nextStarred: boolean) => void;
  onOpen: (id: string) => void;
}) {
  const { t } = useTranslation();
  const { isMobile, selecting } = selection;
  return (
    <Table
      density="comfortable"
      stickyHeader
      aria-label={t("outbox.sentTableAria")}
      data-mailbox="sent"
      className="min-w-[640px]"
    >
      <TableHeader>
        <TableRow>
          <MailHeading
            label={t("outbox.colRecipient")}
            count={items.length}
            hasMore={hasMore}
            selection={selection}
            className="w-[220px]"
          />
          <TableHead scope="col">{t("outbox.colSubject")}</TableHead>
          <TableHead scope="col" align="right" className="w-[148px]">
            {t("outbox.colSentAt")}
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

          return (
            <MailRow
              key={m.id}
              item={m}
              subject={subject}
              contact={m.toAddress}
              keyword={keyword}
              selection={selection}
              selectedId={selectedId}
              onToggleStar={onToggleStar}
              onOpen={onOpen}
            >
              <th
                scope="row"
                className="px-3.5 py-3 text-left font-normal [overflow-wrap:anywhere]"
              >
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-mail-subject=""
                    title={subject}
                    aria-label={[subject, m.hasAttachments && t("mailbox.hasAttachments")]
                      .filter(Boolean)
                      .join(" · ")}
                    aria-pressed={selecting ? selection.checkedIds.has(m.id) : undefined}
                    disabled={selecting && selection.pending}
                    className="min-h-7 min-w-0 flex-1 cursor-pointer truncate rounded-md text-left text-[14px] font-semibold text-glaze-ink transition-colors outline-none enabled-hover:text-glaze-active-icon focus-visible:ring-2 focus-visible:ring-glaze-accent"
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
                  {m.archivedAt && (
                    <HueTag tone="neutral" size="xs" className="shrink-0">
                      {t("mailbox.views.archived")}
                    </HueTag>
                  )}
                </div>
                {m.snippet && (
                  <p className="m-0 mt-0.5 line-clamp-1 text-[12.5px] font-normal text-glaze-muted">
                    <MailMatch text={m.snippet} keyword={keyword} />
                  </p>
                )}
              </th>
            </MailRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
