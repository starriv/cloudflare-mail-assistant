import { ArrowRight, CaretDown, Sparkle } from "@phosphor-icons/react";
import { cn } from "cn";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useGlance } from "@/api";
import { Button } from "@/components/ui/button";
import { HueTag } from "@/components/ui/hue-tag";
import { StatusDot } from "@/components/ui/status-dot";
import { useDateFormat } from "@/lib/format";
import { navigate, PAGE_PATH } from "@/lib/url-state";

const COLLAPSED_KEY = "glaze-glance-minibar-collapsed";

function readInitialCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function GlanceMiniBar() {
  const { t } = useTranslation();
  const fmt = useDateFormat();
  const glance = useGlance();
  const [collapsed, setCollapsed] = useState(readInitialCollapsed);

  const data = glance.data;
  if (!data?.config.enabled) return null;

  const openTodos = data.todos.filter((item) => item.status === "open").length;
  const importantCount = data.state.report?.importantItems.length ?? 0;

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(COLLAPSED_KEY, next ? "1" : "0");
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-inner bg-(--glaze-periwinkle-50) px-3.5 py-2.5">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-expanded={!collapsed}
          className="inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-[13px] font-bold text-(--glaze-periwinkle-900)"
        >
          <Sparkle size={15} weight="fill" className="text-glaze-active-icon" aria-hidden="true" />
          <span>{t("nav.glance")}</span>
          <CaretDown
            size={13}
            weight="bold"
            aria-hidden="true"
            className={cn("text-glaze-active-icon transition-transform", collapsed && "-rotate-90")}
          />
        </button>

        {!collapsed && (
          <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-(--glaze-periwinkle-700)">
            {data.state.status === "running" && (
              <span className="inline-flex items-center gap-1.5 font-medium">
                <StatusDot status="info" mode="ripple" size="sm" />
                {t("glance.statusRunning")}
              </span>
            )}
            <span>
              {t("glance.miniSummary", {
                hours: data.state.windowHours,
                count: data.state.sourceCount,
              })}
            </span>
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
            {data.state.lastSucceededAt && (
              <span className="hidden text-glaze-muted sm:inline">
                · {fmt.short(data.state.lastSucceededAt)}
              </span>
            )}
          </div>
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
