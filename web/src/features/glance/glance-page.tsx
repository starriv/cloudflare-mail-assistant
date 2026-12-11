import { ArrowsClockwise, CheckCircle, GearSix, Sparkle } from "@phosphor-icons/react";
import { cn } from "cn";
import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useGlance, useRefreshGlance } from "@/api";
import { AlertBannerCard } from "@/components/cards/alert-banner-card";
import { Button } from "@/components/ui/button";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { Select, type SelectOption } from "@/components/ui/select";
import { StatusDot } from "@/components/ui/status-dot";
import { Tile } from "@/components/ui/tile";
import { useToast } from "@/components/ui/toast";
import { useCompose } from "@/features/messages/compose-context";
import { MessageDetail } from "@/features/messages/message-detail";
import { useDateFormat } from "@/lib/format";
import { navigate, PAGE_PATH } from "@/lib/url-state";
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

  const data = glance.data;
  const effectiveHours = pendingHours ?? data?.state.windowHours ?? data?.config.windowHours ?? 24;

  const windowOptions: SelectOption[] = useMemo(() => {
    const hoursSet = new Set([12, 24, 48, 72, 168, effectiveHours]);
    if (data?.config.windowHours) hoursSet.add(data.config.windowHours);
    return [...hoursSet]
      .sort((a, b) => a - b)
      .map((hours) => ({ value: String(hours), label: t("glance.windowPreset", { hours }) }));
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

  const { state, todos, sources, config } = data;
  const openTodos = todos.filter((item) => item.status === "open").length;
  const isRunning = state.status === "running" || refresh.isPending;

  const mobileTabs: SegmentedOption<MobileTab>[] = [
    { value: "report", label: t("glance.mobileReportTab") },
    { value: "todos", label: `${t("glance.mobileTodosTab")} (${openTodos})` },
  ];

  const statusLine = isRunning
    ? t("glance.statusRunning")
    : state.status === "error"
      ? t("glance.statusError")
      : state.lastSucceededAt
        ? t("glance.statusReady", {
            time: fmt.short(state.lastSucceededAt),
            trigger:
              state.triggerReason === "email"
                ? t("glance.triggerEmail")
                : t("glance.triggerManual"),
          })
        : t("glance.statusIdle");

  return (
    <div className="flex flex-col gap-4">
      {/* 顶部滑动窗口与实时状态栏 */}
      <Tile size="f" tone="white" padding="compact" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <StatusDot
              status={isRunning ? "info" : state.status === "error" ? "error" : "normal"}
              mode={isRunning ? "ripple" : "static"}
              size="md"
            />
            <div className="flex min-w-0 flex-col">
              <span className="text-[13.5px] font-bold text-glaze-ink">{statusLine}</span>
              <span className="text-[12px] text-glaze-muted">
                {t("glance.windowStats", {
                  hours: state.windowHours,
                  max: state.windowMaxMessages,
                  count: state.sourceCount,
                  focus: state.focusCount,
                  normal: state.normalCount,
                })}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="w-[144px]">
              <Select
                ariaLabel={t("glance.windowSelectAria")}
                value={String(effectiveHours)}
                options={windowOptions}
                size="sm"
                onValueChange={(v) => {
                  void handleRefresh(Number(v));
                }}
              />
            </div>

            <Button
              type="button"
              variant="primary"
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
              className="h-9 w-9"
            >
              <GearSix size={16} weight="duotone" aria-hidden="true" />
            </Button>
          </div>
        </div>

        {!config.enabled && (
          <div className="rounded-inner bg-glaze-warn-bg px-3.5 py-2 text-[12.5px] font-medium text-glaze-warn-fg">
            {t("glance.autoDisabledHint")}
          </div>
        )}
      </Tile>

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
        <Tile size="f" tone="white" className="items-center gap-3 py-12 text-center">
          <Sparkle
            size={28}
            weight="duotone"
            className="text-glaze-active-icon"
            aria-hidden="true"
          />
          <div className="flex flex-col gap-1">
            <h2 className="m-0 font-glaze-display text-[17px] font-extrabold text-glaze-ink">
              {t("glance.emptyTitle")}
            </h2>
            <p className="m-0 max-w-md text-[13.5px] text-glaze-muted">{t("glance.emptyDesc")}</p>
          </div>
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
          <GlanceSummaryBanner report={state.report} onJumpSection={jumpSection} />

          {state.sourceCount === 0 && todos.length === 0 ? (
            <Tile size="f" tone="white" className="items-center gap-2 py-10 text-center">
              <CheckCircle
                size={28}
                weight="duotone"
                className="text-glaze-ok-fg"
                aria-hidden="true"
              />
              <p className="m-0 text-[14px] font-semibold text-glaze-ink">
                {t("glance.allClearTitle")}
              </p>
              <p className="m-0 text-[13px] text-glaze-muted">{t("glance.allClearDesc")}</p>
            </Tile>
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
                    <Tile size="f" tone="white" className="items-center gap-2 py-10 text-center">
                      <CheckCircle
                        size={28}
                        weight="duotone"
                        className="text-glaze-ok-fg"
                        aria-hidden="true"
                      />
                      <p className="m-0 text-[14px] font-semibold text-glaze-ink">
                        {t("glance.allClearTitle")}
                      </p>
                      <p className="m-0 text-[13px] text-glaze-muted">{t("glance.allClearDesc")}</p>
                    </Tile>
                  ) : (
                    <GlanceReportList
                      report={state.report}
                      sources={sources}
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
