import { cn } from "cn";
import { useTranslation } from "react-i18next";
import { useStats } from "@/api/queries";
import { AlertBannerCard } from "@/components/cards/alert-banner-card";
import { useViewState } from "@/lib/url-state";
import { OverviewPanels } from "./overview";
import { StatTiles } from "./stat-tiles";

export function OverviewPage() {
  const { t } = useTranslation();
  const [view] = useViewState();
  const stats = useStats(view.range);

  return (
    <div className="flex flex-col gap-4">
      {stats.isError && (
        <AlertBannerCard
          tone="coral"
          title={t("overview.loadFailed")}
          description={stats.error.message}
          actionLabel={t("common.retry")}
          onAction={() => stats.refetch()}
        />
      )}

      <div
        className={cn(
          "flex flex-col gap-4 transition-opacity duration-150",
          stats.isPlaceholderData && "opacity-60",
        )}
        aria-busy={stats.isFetching}
      >
        <StatTiles stats={stats.data} />
        {stats.data && <OverviewPanels stats={stats.data} />}
      </div>
    </div>
  );
}
