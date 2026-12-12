import { ArrowsClockwise, CheckCircle, GearSix } from "@phosphor-icons/react";
import { useIsMutating, useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { useCallback, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { glanceKeys, useGlance, useRefreshGlance } from "@/api";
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
  const client = useQueryClient();
  const refreshing = useIsMutating({ mutationKey: glanceKeys.refresh() }) > 0;
  const { openCompose } = useCompose();

  const [selectedMessageId, setSelectedMessageId] = useState("");
  const [mobileTab, setMobileTab] = useState<MobileTab>("report");
  const [pendingHours, setPendingHours] = useState<number | null>(null);
  const [lowExpanded, setLowExpanded] = useState(false);

  const data = glance.data;
  const effectiveHours = pendingHours ?? data?.state.windowHours ?? 24;
  const isRunning = data?.state.status === "running" || refreshing;

  const rangeOptions: SegmentedOption<string>[] = useMemo(() => {
    const hoursSet = new Set([24, 72, 168, effectiveHours]);
    if (data?.config.windowHours) hoursSet.add(data.config.windowHours);
    return [...hoursSet]
      .sort((a, b) => a - b)
      .map((hours) => ({ value: String(hours), label: formatGlanceRange(hours, t) }));
  }, [data?.config.windowHours, effectiveHours, t]);

  const handleRefresh = useCallback(
    async (windowHours: number) => {
      if (isRunning || client.isMutating({ mutationKey: glanceKeys.refresh() })) return;
      setPendingHours(windowHours);
      try {
        const result = await refresh.mutateAsync({ windowHours });
        if (result.state.status === "ready" && result.state.windowHours === windowHours) {
          toast({ title: t("glance.refreshedToast"), status: "normal" });
        }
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
    [client, isRunning, refresh, t, toast],
  );

  const jumpSection = useCallback((section: "important" | "normal" | "low") => {
    // 从待办切回速览时，先让目标在移动端可见，再转移键盘焦点。
    flushSync(() => {
      setMobileTab("report");
      if (section === "low") setLowExpanded(true);
    });
    const target = document.getElementById(`glance-section-${section}`);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "start" });
  }, []);

  if (glance.isPending) {
    return (
      <Tile size="f" tone="white" className="items-center justify-center py-14">
        <p aria-live="polite" className="m-0 text-[14px] text-glaze-subtle">
          {t("glance.loading")}
        </p>
      </Tile>
    );
  }

  const loadError = glance.isError && (
    <AlertBannerCard
      tone="coral"
      title={t("glance.loadFailed")}
      description={glance.error.message}
      actionLabel={t("common.retry")}
      onAction={() => void glance.refetch({ cancelRefetch: false })}
    />
  );
  if (!data) return loadError;

  const { state, todos, sources } = data;
  const openTodos = todos.filter((item) => item.status === "open").length;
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

  const reportList = state.report && hasReportSections && (
    <GlanceReportList
      report={state.report}
      sources={sources}
      lowExpanded={lowExpanded}
      onLowExpandedChange={setLowExpanded}
      onOpenMessage={setSelectedMessageId}
    />
  );
  const todoPanel = todos.length > 0 && (
    <GlanceTodoPanel todos={todos} onOpenMessage={setSelectedMessageId} />
  );
  const idle = !state.report && !isRunning && state.status === "idle";

  return (
    <div className="flex min-w-0 flex-col gap-4 [overflow-wrap:anywhere]">
      {loadError}
      <div className="flex flex-wrap items-center justify-between gap-3 px-0.5">
        <div
          inert={isRunning}
          className={cn("max-w-full overflow-x-auto pb-0.5", isRunning && "opacity-60")}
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
            aria-live="polite"
            disabled={isRunning}
            onClick={() => void handleRefresh(effectiveHours)}
          >
            <ArrowsClockwise
              size={14}
              weight="bold"
              aria-hidden="true"
              className={cn(isRunning && "animate-spin")}
            />
            {isRunning
              ? t("glance.refreshingBtn")
              : idle
                ? t("glance.runNowBtn")
                : t("glance.refreshBtn")}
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

      {!loadError && !isRunning && state.status === "error" && (
        <AlertBannerCard
          tone="coral"
          title={t("glance.errorBannerTitle")}
          description={state.lastError || t("common.unknownError")}
          actionLabel={t("common.retry")}
          onAction={() => void handleRefresh(effectiveHours)}
        />
      )}

      {state.report && state.sourceCount > 0 && (
        <GlanceSummaryBanner report={state.report} onJumpSection={jumpSection} />
      )}

      {reportList && todoPanel ? (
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
            <div className={cn(mobileTab !== "report" && "max-lg:hidden")}>{reportList}</div>
            <div className={cn("lg:sticky lg:top-4", mobileTab !== "todos" && "max-lg:hidden")}>
              {todoPanel}
            </div>
          </div>
        </>
      ) : (
        reportList ||
        todoPanel ||
        (!loadError &&
          (isRunning ? (
            <Tile size="f" tone="white" className="items-center gap-2.5 py-16 text-center">
              <ArrowsClockwise
                size={24}
                weight="bold"
                className="animate-spin text-glaze-muted"
                aria-hidden="true"
              />
              <p aria-live="polite" className="m-0 text-[14px] text-glaze-subtle">
                {t("glance.runningTitle")}
              </p>
            </Tile>
          ) : idle ? (
            <Tile size="f" tone="white" className="items-center gap-3 py-16 text-center">
              <p className="m-0 text-[14.5px] font-semibold text-glaze-ink">
                {t("glance.idleTitle")}
              </p>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => void handleRefresh(effectiveHours)}
              >
                {t("glance.runNowBtn")}
              </Button>
            </Tile>
          ) : (
            state.status === "ready" &&
            state.sourceCount === 0 && (
              <Tile size="f" tone="white" className="items-center gap-2.5 py-16 text-center">
                <CheckCircle
                  size={28}
                  weight="duotone"
                  className="text-glaze-ok-fg"
                  aria-hidden="true"
                />
                <p className="m-0 text-[14.5px] font-semibold text-glaze-ink">
                  {t("glance.allClearTitle", { range: formatGlanceRange(state.windowHours, t) })}
                </p>
              </Tile>
            )
          )))
      )}

      <MessageDetail
        id={selectedMessageId}
        onClose={() => setSelectedMessageId("")}
        onSelectMessage={setSelectedMessageId}
        onOpenCompose={openCompose}
      />
    </div>
  );
}
