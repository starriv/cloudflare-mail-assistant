import { FileText, MagnifyingGlass, PencilSimpleLine, X } from "@phosphor-icons/react";
import {
  KEY_INFO_FIELDS,
  type KeyInfoField,
  MAILBOX_VIEWS,
  type MailboxCounts,
  type MailboxView,
} from "@server/api/contract";
import { cn } from "cn";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CountBadge } from "@/components/ui/count-badge";
import { Input } from "@/components/ui/input";
import { Select, type SelectOption } from "@/components/ui/select";
import { CATEGORY_ORDER } from "@/lib/labels";
import { PRESS_CLASS } from "@/lib/motion";
import type { MailboxFilters, MailboxViewState } from "@/lib/url-state";

const ALL_VALUE = "__all__";

export interface MessageFiltersProps {
  filters: MailboxFilters;
  counts?: MailboxCounts | undefined;
  draftCount?: number | undefined;
  onChange: (patch: Partial<MailboxViewState>, opts?: { replace?: boolean }) => void;
  onCompose: () => void;
  onOpenDrafts: () => void;
}

function viewBadgeCount(view: MailboxView, counts?: MailboxCounts): number {
  if (!counts) return 0;
  switch (view) {
    case "focus":
      return counts.focusUnread;
    case "digest":
      return counts.digestPending;
    case "quarantine":
      return counts.quarantineUnread;
    case "snoozed":
      return counts.snoozedCount;
    default:
      return 0;
  }
}

export function MessageFilters({
  filters,
  counts,
  draftCount = 0,
  onChange,
  onCompose,
  onOpenDrafts,
}: MessageFiltersProps) {
  const { t } = useTranslation();
  const [q, setQ] = useState(filters.q);

  useEffect(() => setQ(filters.q), [filters.q]);

  useEffect(() => {
    const next = q.trim();
    if (next === filters.q) return;
    const tId = setTimeout(() => onChange({ q: next }, { replace: true }), 300);
    return () => clearTimeout(tId);
  }, [q, filters.q, onChange]);

  const categoryOptions: SelectOption[] = [
    { value: ALL_VALUE, label: t("messages.allCategories") },
    ...CATEGORY_ORDER.map((c) => ({ value: c, label: t(`domain.categories.${c}`) })),
  ];

  const keyInfoOptions: SelectOption[] = [
    { value: ALL_VALUE, label: t("mailbox.allKeyInfo") },
    ...KEY_INFO_FIELDS.map((k: KeyInfoField) => ({
      value: k,
      label: t(`mailbox.keyInfoFilter.${k}`),
    })),
  ];

  return (
    <div className="flex flex-col gap-3.5">
      {/* Top Bar: Smart Views + Compose / Drafts */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <nav aria-label={t("mailbox.viewsAria")} className="flex flex-wrap items-center gap-1.5">
          {MAILBOX_VIEWS.map((v) => {
            const active = filters.view === v;
            const badge = viewBadgeCount(v, counts);
            return (
              <button
                key={v}
                type="button"
                aria-pressed={active}
                // Sent mail is always read and the checkbox is hidden there, so a
                // carried-over unreadOnly would leave the Sent list permanently empty.
                onClick={() =>
                  onChange(v === "sent" ? { view: v, unreadOnly: false } : { view: v })
                }
                className={cn(
                  "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-glaze-accent",
                  PRESS_CLASS,
                  active
                    ? "bg-glaze-active-bg text-glaze-active-fg"
                    : "bg-glaze-pill text-glaze-label hover:bg-glaze-line/70 hover:text-glaze-ink",
                )}
              >
                <span>{t(`mailbox.views.${v}`)}</span>
                {badge > 0 && <CountBadge count={badge} />}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={onOpenDrafts}>
            <FileText size={15} weight="duotone" aria-hidden="true" />
            {t("mailbox.draftsBtn")}
            {draftCount > 0 && <CountBadge count={draftCount} />}
          </Button>
          <Button type="button" variant="primary" size="sm" onClick={onCompose}>
            <PencilSimpleLine size={15} weight="bold" aria-hidden="true" />
            {t("mailbox.composeBtn")}
          </Button>
        </div>
      </div>

      {/* Search & AI Filter Bar */}
      <search>
        <form
          method="get"
          action="/dashboard/messages"
          className="flex flex-wrap items-center gap-2.5"
          onSubmit={(e) => e.preventDefault()}
        >
          <Input
            aria-label={t("messages.searchAria")}
            name="q"
            type="search"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder={t("messages.searchPlaceholder")}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            leadingIcon={<MagnifyingGlass size={16} weight="bold" className="text-glaze-subtle" />}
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
            wrapperClassName="min-w-[200px] flex-1 basis-[240px]"
          />

          <div className="w-[152px] max-sm:flex-1">
            <Select
              ariaLabel={t("messages.filterCategoryAria")}
              value={filters.category || ALL_VALUE}
              options={categoryOptions}
              onValueChange={(v) =>
                onChange({
                  category: (v === ALL_VALUE ? "" : v) as MailboxFilters["category"],
                })
              }
            />
          </div>

          <div className="w-[158px] max-sm:flex-1">
            <Select
              ariaLabel={t("mailbox.filterKeyInfoAria")}
              value={filters.hasKeyInfo || ALL_VALUE}
              options={keyInfoOptions}
              onValueChange={(v) =>
                onChange({
                  hasKeyInfo: (v === ALL_VALUE ? "" : v) as MailboxFilters["hasKeyInfo"],
                })
              }
            />
          </div>

          {filters.view !== "sent" && (
            <div className="px-1.5">
              <Checkbox
                checked={filters.unreadOnly}
                onCheckedChange={(checked) => onChange({ unreadOnly: Boolean(checked) })}
                label={t("mailbox.unreadOnly")}
              />
            </div>
          )}
        </form>
      </search>
    </div>
  );
}
