import { ArrowsClockwise, PencilSimpleLine } from "@phosphor-icons/react";
import type { RangeKey } from "@server/dashboard/contract";
import { cn } from "cn";
import { useTranslation } from "react-i18next";
import { usePageRefresh } from "@/api";
import { Button } from "@/components/ui/button";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Tooltip } from "@/components/ui/tooltip";
import { useCompose } from "@/features/messages/compose-context";
import { type Page, useViewState } from "@/lib/url-state";
import { LanguageSwitcher } from "./language-switcher";
import { ThemeToggle } from "./theme-toggle";
import { UserMenu } from "./user-menu";

export function Header({ page }: { page: Page }) {
  const { t } = useTranslation();
  const [view, setView] = useViewState();
  const { openCompose } = useCompose();
  // The messages/sent pages use mailbox URL state (view/filters), not the overview range:
  // showing the range there would do nothing and rewrite the URL, dropping its filters.
  const showRangeControl = page === "overview";
  const showRefresh =
    page === "overview" || page === "glance" || page === "messages" || page === "sent";
  const { isRefreshing: fetching, refresh } = usePageRefresh(page);

  const rangeOptions: SegmentedOption<RangeKey>[] = [
    { value: "1d", label: t("common.range1d") },
    { value: "7d", label: t("common.range7d") },
    { value: "30d", label: t("common.range30d") },
  ];

  return (
    <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-tile bg-glaze-card px-4 py-3 sm:px-6">
      <div className="flex min-w-0 items-center gap-2.5">
        <SidebarTrigger />
        <h1 className="m-0 truncate font-glaze-display text-[19px] leading-tight font-extrabold tracking-[-0.02em] text-glaze-ink sm:text-[21px]">
          {t(`nav.${page}`)}
        </h1>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="primary"
          size="icon"
          aria-label={t("mailbox.composeBtn")}
          onClick={() => openCompose({})}
          className="h-9 w-9 md:hidden"
        >
          <PencilSimpleLine size={16} weight="bold" aria-hidden="true" />
        </Button>
        {showRefresh && (
          <>
            {showRangeControl && (
              <SegmentedControl
                ariaLabel={t("common.rangeAria")}
                size="sm"
                value={view.range}
                options={rangeOptions}
                onValueChange={(range) => setView({ range })}
              />
            )}
            <Tooltip
              content={fetching ? t("common.refreshing") : t("common.refresh")}
              side="bottom"
            >
              <Button
                variant="ghost"
                size="icon"
                aria-label={fetching ? t("common.refreshing") : t("common.refresh")}
                onClick={refresh}
                disabled={fetching}
                className="h-9 w-9"
              >
                <ArrowsClockwise
                  size={16}
                  weight="bold"
                  aria-hidden="true"
                  className={cn(fetching && "animate-spin")}
                />
              </Button>
            </Tooltip>
            <span className="mx-0.5 hidden h-4 w-px bg-glaze-divider sm:inline-block" />
          </>
        )}
        <LanguageSwitcher />
        <ThemeToggle />
        <UserMenu />
      </div>
    </header>
  );
}
