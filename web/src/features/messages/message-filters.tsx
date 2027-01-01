import {
  Archive,
  Clock,
  FadersHorizontal,
  ShieldWarning,
  Sparkle,
  Stack,
  Star,
  Tray,
  X,
} from "@phosphor-icons/react";
import {
  INBOUND_MAILBOX_VIEWS,
  type InboundMailboxView,
  KEY_INFO_FIELDS,
  type KeyInfoField,
  type MailboxCounts,
} from "@server/api/contract";
import { cn } from "cn";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Checkbox, Select, type SelectOption } from "@/components/controls";
import { SearchInput } from "@/components/search-input";
import { Button } from "@/components/ui/button";
import { CountBadge } from "@/components/ui/count-badge";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { CATEGORY_ORDER } from "@/lib/labels";
import type { MailboxFilters, MailboxViewState } from "@/lib/url-state";
import type { useMailSearch } from "./use-mail-search";

const ALL_VALUE = "__all__";

export interface MessageFiltersProps {
  filters: MailboxFilters;
  search: ReturnType<typeof useMailSearch>;
  counts?: MailboxCounts | undefined;
  onChange: (patch: Partial<MailboxViewState>, opts?: { replace?: boolean }) => void;
}

const VIEW_ICONS = {
  focus: Sparkle,
  inbox: Tray,
  snoozed: Clock,
  starred: Star,
  archived: Archive,
  quarantine: ShieldWarning,
  all: Stack,
} satisfies Record<InboundMailboxView, typeof Tray>;

function viewBadgeCount(view: InboundMailboxView, counts?: MailboxCounts): number {
  if (!counts) return 0;
  switch (view) {
    case "focus":
      return counts.focusUnread;
    case "inbox":
      return counts.inboxUnread;
    case "quarantine":
      return counts.quarantineUnread;
    case "snoozed":
      return counts.snoozedCount;
    default:
      return 0;
  }
}

export function MessageFilters({ filters, counts, onChange, search }: MessageFiltersProps) {
  const { t } = useTranslation();
  const filterId = useId();
  const filterToggle = useRef<HTMLButtonElement>(null);
  const viewCount = viewBadgeCount(filters.view, counts);
  const count = [
    filters.range,
    filters.outcome,
    filters.category,
    filters.hasKeyInfo,
    filters.hasAttachments,
    filters.readStatus,
  ].filter(Boolean).length;
  const [showFilters, setShowFilters] = useState(false);
  const scope = [
    filters.range && {
      field: "range",
      label: t("messages.recent", { range: t(`common.range${filters.range}`) }),
    },
    filters.outcome && { field: "outcome", label: t(`domain.actions.${filters.outcome}`) },
    filters.readStatus && {
      field: "readStatus",
      label: t(filters.readStatus === "unread" ? "mailbox.unreadOnly" : "mailbox.readOnly"),
    },
  ] as const;
  function clearFilters() {
    onChange({
      range: "",
      outcome: "",
      category: "",
      hasKeyInfo: "",
      hasAttachments: false,
      readStatus: "",
    });
    filterToggle.current?.focus({ preventScroll: true });
  }

  const categoryOptions: SelectOption[] = [
    { value: ALL_VALUE, label: t("messages.allCategories") },
    ...[...CATEGORY_ORDER, "unclassified" as const].map((c) => ({
      value: c,
      label: t(`domain.categories.${c}`),
    })),
  ];

  const keyInfoOptions: SelectOption[] = [
    { value: ALL_VALUE, label: t("mailbox.allKeyInfo") },
    ...KEY_INFO_FIELDS.map((k: KeyInfoField) => ({
      value: k,
      label: t(`mailbox.keyInfoFilter.${k}`),
    })),
  ];

  return (
    <div className="@container/filters flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2 lg:gap-x-5">
        <div className="min-w-0 flex-1 lg:max-w-[210px] lg:@min-[780px]/filters:hidden">
          <Select
            aria-label={
              viewCount && filters.view !== "snoozed"
                ? `${t("mailbox.viewsAria")} · ${t("mailbox.unreadCount", { count: viewCount })}`
                : t("mailbox.viewsAria")
            }
            value={filters.view}
            options={INBOUND_MAILBOX_VIEWS.map((view) => {
              const count = viewBadgeCount(view, counts);
              const label = t(`mailbox.views.${view}`);
              return {
                value: view,
                label: count ? `${label} · ${count}` : label,
              };
            })}
            onValueChange={(view) => onChange({ view: view as InboundMailboxView })}
          />
        </div>
        <nav
          aria-label={t("mailbox.viewsAria")}
          className="hidden max-w-full flex-wrap items-center gap-1 lg:@min-[780px]/filters:flex @max-[1060px]/filters:basis-full @min-[1160px]/filters:gap-x-3"
        >
          {INBOUND_MAILBOX_VIEWS.map((v) => {
            const active = filters.view === v;
            const Icon = VIEW_ICONS[v];
            const badge = viewBadgeCount(v, counts);
            return (
              <button
                key={v}
                type="button"
                aria-pressed={active}
                aria-label={
                  badge && v !== "snoozed"
                    ? `${t(`mailbox.views.${v}`)} ${t("mailbox.unreadCount", { count: badge })}`
                    : undefined
                }
                onClick={() => !active && onChange({ view: v })}
                className={cn(
                  "mail-tab inline-flex h-10 shrink-0 items-center gap-1.5 px-2 text-[13px] font-medium forced-colors:aria-[pressed=true]:outline-2",
                  active ? "font-semibold text-glaze-active-icon" : "text-glaze-muted",
                )}
              >
                <Icon size={17} weight={active ? "fill" : "regular"} aria-hidden="true" />
                <span>{t(`mailbox.views.${v}`)}</span>{" "}
                {badge > 0 && (
                  <CountBadge
                    hue="neutral"
                    count={badge}
                    className={cn(
                      "h-[18px] min-w-[18px] px-1.5 text-[11px]",
                      active && "bg-glaze-active-bg text-glaze-active-icon",
                    )}
                  />
                )}
              </button>
            );
          })}
        </nav>
        <div className="contents lg:flex lg:min-w-0 lg:flex-1 lg:basis-[320px] lg:items-center lg:justify-end lg:gap-2">
          <search className="order-last w-full lg:order-none lg:min-w-0 lg:flex-1 lg:@min-[1160px]/filters:max-w-[360px]">
            <form method="get" action="/dashboard/messages" onSubmit={search.submit}>
              <SearchInput
                aria-label={t("messages.searchAria")}
                name="q"
                type="search"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder={t("messages.searchPlaceholder")}
                {...search.input}
                wrapperClassName="lg:h-9 lg:rounded-xl lg:px-3"
              />
            </form>
          </search>
          <Button
            type="button"
            variant={count || showFilters ? "soft" : "secondary"}
            ref={filterToggle}
            aria-expanded={showFilters}
            aria-controls={filterId}
            onClick={() => setShowFilters((value) => !value)}
            className="shrink-0 px-3 lg:h-9 lg:rounded-xl lg:text-[13px]"
          >
            <FadersHorizontal size={16} weight="bold" aria-hidden="true" />
            {t("messages.filters")}
            {count > 0 && <CountBadge hue="ink" count={count} />}
          </Button>
        </div>
      </div>

      {scope.some(Boolean) && (
        <div className="flex flex-wrap items-center gap-2">
          {scope.map(
            (item) =>
              item && (
                <Button
                  key={item.field}
                  type="button"
                  size="sm"
                  variant="soft"
                  className="pointer-coarse:h-10"
                  aria-label={t("messages.removeScope", { label: item.label })}
                  onClick={() => {
                    onChange({ [item.field]: "" });
                    filterToggle.current?.focus({ preventScroll: true });
                  }}
                >
                  {item.label}
                  <X size={12} aria-hidden="true" />
                </Button>
              ),
          )}
        </div>
      )}
      <div
        id={filterId}
        className={cn("w-full flex-wrap items-center gap-2.5", showFilters ? "flex" : "hidden")}
      >
        <div className="w-[152px] @max-[780px]/filters:min-w-[130px] @max-[780px]/filters:flex-1">
          <Select
            aria-label={t("messages.filterCategoryAria")}
            value={filters.category || ALL_VALUE}
            options={categoryOptions}
            onValueChange={(v) =>
              onChange({
                category: (v === ALL_VALUE ? "" : v) as MailboxFilters["category"],
              })
            }
          />
        </div>

        <div className="w-[158px] @max-[780px]/filters:min-w-[130px] @max-[780px]/filters:flex-1">
          <Select
            aria-label={t("mailbox.filterKeyInfoAria")}
            value={filters.hasKeyInfo || ALL_VALUE}
            options={keyInfoOptions}
            onValueChange={(v) =>
              onChange({
                hasKeyInfo: (v === ALL_VALUE ? "" : v) as MailboxFilters["hasKeyInfo"],
              })
            }
          />
        </div>

        <SegmentedControl<MailboxFilters["readStatus"]>
          aria-label={t("mailbox.readStatus")}
          value={filters.readStatus}
          size="sm"
          options={[
            { value: "", label: t("mailbox.anyReadStatus") },
            { value: "unread", label: t("mailbox.unread") },
            { value: "read", label: t("mailbox.read") },
          ]}
          onValueChange={(readStatus) => onChange({ readStatus })}
        />
        <Checkbox
          checked={filters.hasAttachments}
          onCheckedChange={(checked) => onChange({ hasAttachments: Boolean(checked) })}
          label={t("mailbox.hasAttachments")}
        />
        {count > 0 && (
          <Button variant="ghost" size="sm" type="button" onClick={clearFilters}>
            {t("messages.clearFilters")}
          </Button>
        )}
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="ms-auto lg:@min-[780px]/filters:hidden"
          onClick={() => {
            setShowFilters(false);
            filterToggle.current?.focus({ preventScroll: true });
          }}
        >
          {t("messages.collapseFilters")}
        </Button>
      </div>
      {!showFilters && (filters.category || filters.hasKeyInfo || filters.hasAttachments) && (
        <div className="flex w-full flex-wrap items-center gap-2">
          <span className="flex-1 text-xs font-medium text-glaze-label">
            {[
              filters.category && t(`domain.categories.${filters.category}`),
              filters.hasKeyInfo && t(`mailbox.keyInfoFilter.${filters.hasKeyInfo}`),
              filters.hasAttachments && t("mailbox.hasAttachments"),
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
            {t("messages.clearFilters")}
          </Button>
        </div>
      )}
    </div>
  );
}
