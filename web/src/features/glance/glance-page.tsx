import { ArrowsClockwise, CheckCircle, GearSix, Sparkle } from "@phosphor-icons/react";
import { cn } from "cn";
import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useGlance, useRefreshGlance } from "@/api";
import { AlertBannerCard } from "@/components/cards/alert-banner-card";
import { Button } from "@/components/ui/button";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { Tile } from "@/components/ui/tile";
import { useToast } from "@/components/ui/toast";
import { useCompose } from "@/features/messages/compose-context";
import { MessageDetail } from "@/features/messages/message-detail";
import { useDateFormat } from "@/lib/format";
import { navigate, PAGE_PATH } from "@/lib/url-state";
import { formatGlanceRange } from "./format-range";
import { GlanceReportList } from "./glance-report-list";
import { GlanceSummaryBanner } from "./glance-summary-banner";
import { GlanceTodoPanel } from "./glance-todo-panel";

type MobileTab = "report" | "todos";

export function GlancePage() {
  const { t } = useTranslation();
  const fmt = useDateFormat();
  const toast = useToast();
  const glance = useGlance();
  const refresh = useRefreshGlance();
  const { openCompose } = useCompose();

  const [selectedMessageId, setSelectedMessageId] = useState("");
  const [mobileTab, setMobileTab] = useState<MobileTab>("report");
  const [pendingHours, setPendingHours] = useState<number | null>(null);
  const [lowExpanded, setLowExpanded] = useState(false);

  const data = glance.data;
  const effectiveHours = pendingHours ?? data?.state.windowHours ?? data?.config.windowHours ?? 24;

  const rangeOptions: SegmentedOption<string>[] = useMemo(() => {
    const hoursSet = new Set([24, 72, 168, effectiveHours]);
    if (data?.config.windowHours) hoursSet.add(data.config.windowHours);
    return [...hoursSet]
      .sort((a, b) => a - b)
      .map((hours) => ({ value: String(hours), label: formatGlanceRange(hours, t) }));
  }, [data?.config.windowHours, effectiveHours, t]);

  const handleRefresh = useCallback(
    async (hoursOverride?: number) => {
      if (hoursOverride !== undefined) setPendingHours(hoursOverride);
      try {
        await refresh.mutateAsync(
          hoursOverride !== undefined ? { windowHours: hoursOverride } : {},
        );
        toast({ title: t("glance.refreshedToast"), status: "normal" });
      } catch (err) {
        toast({
          title: t("glance.refreshFailed", {
            message: err instanceof Error ? err.message : String(err),
          }),
          status: "error",
        });
      } finally {
        setPendingHours(null);
      }
    },
    [refresh, t, toast],
  );

  const jumpSection = useCallback((section: "important" | "normal" | "low") => {
    setMobileTab("report");
    if (section === "low") setLowExpanded(true);
    requestAnimationFrame(() => {
      document.getElementById(`glance-section-${section}`)?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  }, []);

  if (glance.isPending) {
    return (
      <Tile size="f" tone="white" className="items-center justify-center py-14">
        <p className="m-0 text-[14px] text-glaze-subtle">{t("glance.loading")}</p>
      </Tile>
    );
  }

  if (glance.isError) {
    return (
      <AlertBannerCard
        tone="coral"
        title={t("glance.loadFailed")}
        description={glance.error.message}
        actionLabel={t("common.retry")}
        onAction={() => glance.refetch()}
      />
    );
  }

  if (!data) return null;

  const { state, todos, sources } = data;
  const openTodos = todos.filter((item) => item.status === "open").length;
  const isRunning = state.status === "running" || refresh.isPending;
  const hasReportSections = Boolean(
    state.report &&
      (state.report.importantItems.length > 0 ||
        state.report.normalItems.length > 0 ||
        state.report.lowPriorityGroups.length > 0),
  );

  const mobileTabs: SegmentedOption<MobileTab>[] = [
    { value: "report", label: t("glance.mobileReportTab") },
    { value: "todos", label: `${t("glance.mobileTodosTab")} (${openTodos})` },
  ];

  const allClearCard = (
    <Tile size="f" tone="white" className="items-center gap-2.5 py-16 text-center">
      <CheckCircle size={28} weight="duotone" className="text-glaze-ok-fg" aria-hidden="true" />
      <p className="m-0 text-[14.5px] font-semibold text-glaze-ink">
        {t("glance.allClearTitle", { range: formatGlanceRange(state.windowHours, t) })}
      </p>
    </Tile>
  );

  return (
    <div className="flex flex-col gap-4">
      {/* 顶部极简控制条 */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-0.5">
        <div
          className={cn(
            "max-w-full overflow-x-auto pb-0.5",
            isRunning && "pointer-events-none opacity-60",
          )}
        >
          <SegmentedControl
            ariaLabel={t("glance.windowSelectAria")}
            size="sm"
            value={String(effectiveHours)}
            options={rangeOptions}
            onValueChange={(v) => {
              const nextHours = Number(v);
              if (isRunning || nextHours === effectiveHours) return;
              void handleRefresh(nextHours);
            }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isRunning && state.lastSucceededAt && (
            <span className="text-[12.5px] text-glaze-muted">
              {t("glance.updatedAt", { time: fmt.short(state.lastSucceededAt) })}
            </span>
          )}

          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={isRunning}
            onClick={() => void handleRefresh(effectiveHours)}
          >
            <ArrowsClockwise
              size={14}
              weight="bold"
              aria-hidden="true"
              className={cn(isRunning && "animate-spin")}
            />
            {isRunning ? t("glance.refreshingBtn") : t("glance.refreshBtn")}
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("nav.settings")}
            onClick={() => navigate(`${PAGE_PATH.settings}?section=ai`)}
            className="h-8 w-8"
          >
            <GearSix size={16} weight="duotone" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {state.status === "error" && state.lastError && (
        <AlertBannerCard
          tone="coral"
          title={t("glance.errorBannerTitle")}
          description={state.lastError}
          actionLabel={t("common.retry")}
          onAction={() => void handleRefresh(effectiveHours)}
        />
      )}

      {!state.report ? (
        <Tile size="f" tone="white" className="items-center gap-3.5 py-16 text-center">
          <Sparkle
            size={28}
            weight="duotone"
            className="text-glaze-active-icon"
            aria-hidden="true"
          />
          <h2 className="m-0 font-glaze-display text-[17px] font-extrabold text-glaze-ink">
            {t("glance.emptyTitle")}
          </h2>
          <Button
            type="button"
            variant="primary"
            disabled={isRunning}
            onClick={() => void handleRefresh(effectiveHours)}
          >
            <Sparkle size={15} weight="bold" aria-hidden="true" />
            {t("glance.runNowBtn")}
          </Button>
        </Tile>
      ) : (
        <>
          {state.sourceCount > 0 && (
            <GlanceSummaryBanner report={state.report} onJumpSection={jumpSection} />
          )}

          {state.sourceCount === 0 && todos.length === 0 ? (
            allClearCard
          ) : state.sourceCount > 0 && !hasReportSections ? (
            todos.length > 0 ? (
              <GlanceTodoPanel todos={todos} onOpenMessage={setSelectedMessageId} />
            ) : null
          ) : (
            <>
              <div className="lg:hidden">
                <SegmentedControl
                  ariaLabel={t("glance.mobileSwitchAria")}
                  size="sm"
                  value={mobileTab}
                  options={mobileTabs}
                  onValueChange={setMobileTab}
                />
              </div>

              <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(320px,1fr)]">
                <div className={cn(mobileTab !== "report" && "max-lg:hidden")}>
                  {state.sourceCount === 0 ? (
                    allClearCard
                  ) : (
                    <GlanceReportList
                      report={state.report}
                      sources={sources}
                      lowExpanded={lowExpanded}
                      onLowExpandedChange={setLowExpanded}
                      onOpenMessage={setSelectedMessageId}
                      onMessagesChanged={() => void glance.refetch()}
                    />
                  )}
                </div>

                <div className={cn(mobileTab !== "todos" && "max-lg:hidden")}>
                  <GlanceTodoPanel todos={todos} onOpenMessage={setSelectedMessageId} />
                </div>
              </div>
            </>
          )}
        </>
      )}

      <MessageDetail
        id={selectedMessageId}
        onClose={() => {
          setSelectedMessageId("");
          void glance.refetch();
        }}
        onSelectMessage={setSelectedMessageId}
        onOpenCompose={openCompose}
      />
    </div>
  );
}
