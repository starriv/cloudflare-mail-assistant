import { ArrowRight, Sparkle } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { useGlance } from "@/api";
import { Button } from "@/components/ui/button";
import { HueTag } from "@/components/ui/hue-tag";
import { StatusDot } from "@/components/ui/status-dot";
import { navigate, PAGE_PATH } from "@/lib/url-state";
import { formatGlanceRange } from "./format-range";

export function GlanceMiniBar() {
  const { t } = useTranslation();
  const glance = useGlance();

  const data = glance.data;
  if (!data?.config.enabled) return null;

  const openTodos = data.todos.filter((item) => item.status === "open").length;
  const importantCount = data.state.report?.importantItems.length ?? 0;
  const isRunning = data.state.status === "running";

  if (!isRunning && data.state.sourceCount === 0 && openTodos === 0) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-inner bg-(--glaze-periwinkle-50) px-3.5 py-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-[12.5px] text-(--glaze-periwinkle-700)">
        <Sparkle size={15} weight="fill" className="text-glaze-active-icon" aria-hidden="true" />
        {isRunning ? (
          <span className="inline-flex items-center gap-1.5 font-medium">
            <StatusDot status="info" mode="ripple" size="sm" />
            {t("glance.refreshingBtn")}
          </span>
        ) : importantCount === 0 && openTodos === 0 ? (
          <span>
            {t("glance.miniSummary", {
              range: formatGlanceRange(data.state.windowHours, t),
              count: data.state.sourceCount,
            })}
          </span>
        ) : (
          <>
            {importantCount > 0 && (
              <HueTag hue="coral" size="sm">
                {t("glance.counts.important", { count: importantCount })}
              </HueTag>
            )}
            {openTodos > 0 && (
              <HueTag hue="periwinkle" size="sm">
                {t("glance.todo.openBadge", { count: openTodos })}
              </HueTag>
            )}
          </>
        )}
      </div>

      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => navigate(PAGE_PATH.glance)}
        className="text-(--glaze-periwinkle-900)"
      >
        <span>{t("glance.openFull")}</span>
        <ArrowRight size={13} weight="bold" aria-hidden="true" />
      </Button>
    </div>
  );
}
