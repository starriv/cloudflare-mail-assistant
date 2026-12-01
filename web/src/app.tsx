import type { SettingsResponse } from "@server/dashboard/contract";
import { useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { keys, useStats } from "@/api/queries";
import { Tile } from "@/components/ui/tile";
import { OverviewPage } from "@/features/overview/overview-page";
import { LeaveDialog } from "@/features/policy/leave-dialog";
import { AppShell } from "@/features/shell/app-shell";
import { DateFormatProvider, DEFAULT_TIMEZONE } from "@/lib/format";
import { CHANGE, hasActiveFilters, PAGE_PATH, usePage, useViewState } from "@/lib/url-state";

const MessagesPage = lazy(() =>
  import("@/features/messages/messages-page").then((m) => ({ default: m.MessagesPage })),
);
const RulesPage = lazy(() =>
  import("@/features/rules/rules-page").then((m) => ({ default: m.RulesPage })),
);
const SettingsPage = lazy(() =>
  import("@/features/settings/settings-page").then((m) => ({ default: m.SettingsPage })),
);

export function App() {
  const { t, i18n } = useTranslation();
  const page = usePage();
  const [view] = useViewState();
  const queryClient = useQueryClient();
  const stats = useStats(view.range, page === "overview");
  const cachedSettings = queryClient.getQueryData<SettingsResponse>(keys.policy("settings"));
  const timeZone = stats.data?.timezone ?? cachedSettings?.readonly.timezone ?? DEFAULT_TIMEZONE;

  useEffect(() => {
    if (page === "overview" && (view.id || hasActiveFilters(view))) {
      window.history.replaceState(null, "", `${PAGE_PATH.messages}${window.location.search}`);
      window.dispatchEvent(new Event(CHANGE));
    }
  }, [page, view]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: update title when language switches
  useEffect(() => {
    document.title = `${t(`nav.${page}`)} · ${t("brand.name")}`;
  }, [page, i18n.language, t]);

  return (
    <DateFormatProvider timeZone={timeZone}>
      <AppShell page={page}>
        {page === "overview" ? <OverviewPage /> : null}
        <Suspense
          fallback={
            <Tile size="f" tone="white" className="items-center justify-center py-14">
              <span className="text-[14px] text-glaze-muted">{t("common.loading")}</span>
            </Tile>
          }
        >
          {page === "messages" ? <MessagesPage /> : null}
          {page === "rules" ? <RulesPage /> : null}
          {page === "settings" ? <SettingsPage /> : null}
        </Suspense>
      </AppShell>
      <LeaveDialog />
    </DateFormatProvider>
  );
}
