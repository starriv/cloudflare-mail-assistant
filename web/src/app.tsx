import { lazy, Suspense, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useCachedSettings, useStats } from "@/api";
import { Tile } from "@/components/ui/tile";
import { OverviewPage } from "@/features/overview/overview-page";
import { LeaveDialog } from "@/features/policy/leave-dialog";
import { AppShell } from "@/features/shell/app-shell";
import { DateFormatProvider, DEFAULT_TIMEZONE } from "@/lib/format";
import {
  hasActiveFilters,
  PAGE_PATH,
  replaceLocation,
  usePage,
  useViewState,
} from "@/lib/url-state";

const GlancePage = lazy(() =>
  import("@/features/glance/glance-page").then((m) => ({ default: m.GlancePage })),
);
const MessagesPage = lazy(() =>
  import("@/features/messages/messages-page").then((m) => ({ default: m.MessagesPage })),
);
const SentPage = lazy(() =>
  import("@/features/sent/sent-page").then((m) => ({ default: m.SentPage })),
);
const SettingsPage = lazy(() =>
  import("@/features/settings/settings-page").then((m) => ({ default: m.SettingsPage })),
);

export function App() {
  const { t, i18n } = useTranslation();
  const page = usePage();
  const [view] = useViewState();
  const stats = useStats(view.range, page === "overview");
  const cachedSettings = useCachedSettings();
  const timeZone =
    stats.data?.timezone ?? cachedSettings.data?.readonly.timezone ?? DEFAULT_TIMEZONE;

  useEffect(() => {
    if (page === "overview" && (view.id || hasActiveFilters(view))) {
      replaceLocation(`${PAGE_PATH.messages}${window.location.search}`);
      return;
    }
    if (page === "messages" && new URLSearchParams(window.location.search).get("view") === "sent") {
      const nextParams = new URLSearchParams(window.location.search);
      nextParams.delete("view");
      const qs = nextParams.toString();
      replaceLocation(`${PAGE_PATH.sent}${qs ? `?${qs}` : ""}`);
      return;
    }
    if (page === "rules") {
      replaceLocation(`${PAGE_PATH.settings}?section=ai&tab=senders`);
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
          {page === "glance" ? <GlancePage /> : null}
          {page === "messages" ? <MessagesPage /> : null}
          {page === "sent" ? <SentPage /> : null}
          {page === "settings" ? <SettingsPage /> : null}
        </Suspense>
      </AppShell>
      <LeaveDialog />
    </DateFormatProvider>
  );
}
