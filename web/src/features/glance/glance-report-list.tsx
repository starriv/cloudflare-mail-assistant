import {
  Archive,
  ArrowSquareOut,
  CaretDown,
  CheckCircle,
  Copy,
  WarningCircle,
} from "@phosphor-icons/react";
import type { GlanceReport, GlanceSourcePreview, GlanceUrgency } from "@server/api/contract";
import { cn } from "cn";
import { useTranslation } from "react-i18next";
import { useBatchMessages } from "@/api";
import { Button } from "@/components/ui/button";
import { HueTag } from "@/components/ui/hue-tag";
import { Tile } from "@/components/ui/tile";
import { useToast } from "@/components/ui/toast";
import { categoryHue } from "@/lib/labels";
import type { Hue } from "@/lib/tokens";
import { useCopy } from "@/lib/use-copy";
import { GlanceSourceButton } from "./glance-source-button";

const titleClass =
  "glaze-focus inline-flex min-h-8 min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-item px-2 py-1 text-left font-bold text-glaze-ink transition-colors enabled-hover:bg-glaze-card enabled-hover:text-glaze-active-fg pointer-coarse:min-h-10";

const copyClass =
  "glaze-focus inline-flex min-h-8 max-w-full cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-xs transition-colors [overflow-wrap:anywhere] enabled-hover:bg-glaze-divider pointer-coarse:min-h-10";

const URGENCY_HUE: Record<GlanceUrgency, Hue> = {
  urgent: "coral",
  action: "peach",
  info: "sky",
};

export interface GlanceReportListProps {
  report: GlanceReport;
  sources: Record<string, GlanceSourcePreview>;
  lowExpanded: boolean;
  onLowExpandedChange: (expanded: boolean) => void;
  onOpenMessage: (id: string) => void;
}

export function GlanceReportList({
  report,
  sources,
  lowExpanded,
  onLowExpandedChange,
  onOpenMessage,
}: GlanceReportListProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const batch = useBatchMessages();

  const lowMessageIds = [...new Set(report.lowPriorityGroups.flatMap((g) => g.messageIds))].filter(
    (id) => Boolean(sources[id]),
  );
  const lowTotalCount = report.lowPriorityGroups.reduce((sum, g) => sum + g.count, 0);

  const copy = useCopy();
  function copyKeyInfo(label: string, value: string) {
    void copy(value, t("mailbox.copiedValue", { label }));
  }

  async function batchOp(ids: string[], op: "mark_read" | "archive") {
    if (!ids.length || batch.isPending) return;
    try {
      const res = await batch.mutateAsync({ ids, op });
      toast({ title: t(`messages.batchResult.${op}`, { count: res.affected }), status: "normal" });
    } catch (err) {
      toast({
        title: t("common.actionFailed", {
          message: err instanceof Error ? err.message : String(err),
        }),
        status: "error",
      });
    }
  }

  const hasUnread = (ids: readonly string[]) =>
    ids.some((id) => sources[id] && !sources[id].isRead);
  const lowUnread = lowMessageIds.filter((id) => !sources[id]?.isRead);

  return (
    <div className="flex flex-col gap-4">
      {/* 1. 重点摘要 */}
      {report.importantItems.length > 0 && (
        <Tile
          tabIndex={-1}
          id="glance-section-important"
          size="f"
          tone="white"
          className="flex flex-col gap-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <WarningCircle
                size={18}
                weight="fill"
                className="text-(--glaze-coral-500)"
                aria-hidden="true"
              />
              <h2 className="m-0 font-glaze-display text-[16px] font-extrabold text-glaze-ink">
                {t("glance.sections.important")}
              </h2>
            </div>
            <HueTag hue="coral" size="sm">
              {report.importantItems.length}
            </HueTag>
          </div>

          <div className="flex flex-col gap-3">
            {report.importantItems.map((item) => {
              const validIds = item.messageIds.filter((id) => Boolean(sources[id]));
              const singleId = validIds.length === 1 ? validIds[0] : undefined;
              const unread = hasUnread(validIds);
              const chips = [
                [t("messages.detail.otp"), item.keyInfo.verificationCode],
                [t("messages.detail.amount"), item.keyInfo.amount],
                [t("messages.detail.deadline"), item.keyInfo.deadline],
                [t("messages.detail.tracking"), item.keyInfo.trackingNumber],
              ].filter((c): c is [string, string] => Boolean(c[1]));

              return (
                <article
                  key={item.id}
                  className={cn(
                    "flex flex-col gap-2.5 rounded-inner border p-4 transition-colors",
                    item.urgency === "urgent"
                      ? "border-(--glaze-coral-300)/70 bg-(--glaze-coral-50)/50"
                      : "border-glaze-line/70 bg-glaze-soft",
                  )}
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <HueTag
                      hue={URGENCY_HUE[item.urgency]}
                      size="sm"
                      className="max-w-full whitespace-normal"
                    >
                      {item.tag === "重点邮件"
                        ? t("mailbox.views.focus")
                        : item.tag === "待跟进"
                          ? t("mailbox.followUp.pending")
                          : item.tag}
                    </HueTag>
                    {singleId ? (
                      <button
                        type="button"
                        onClick={() => onOpenMessage(singleId)}
                        className={cn(titleClass, "text-[14.5px]")}
                      >
                        <span className="min-w-0 [overflow-wrap:anywhere]">{item.title}</span>
                        <ArrowSquareOut
                          size={13}
                          weight="bold"
                          aria-hidden="true"
                          className="shrink-0 opacity-75"
                        />
                      </button>
                    ) : (
                      <h3 className="m-0 text-[14.5px] font-bold text-glaze-ink">{item.title}</h3>
                    )}
                  </div>

                  <p className="m-0 text-[13.5px] leading-relaxed text-glaze-label">
                    {item.summary}
                  </p>

                  {chips.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {chips.map(([label, value]) => (
                        <button
                          key={`${label}-${value}`}
                          type="button"
                          onClick={() => copyKeyInfo(label, value)}
                          className={cn(
                            copyClass,
                            "bg-glaze-active-bg font-semibold text-glaze-active-fg",
                          )}
                        >
                          <span className="text-glaze-active-icon">{label}</span>
                          <span className="min-w-0 font-glaze-mono">{value}</span>
                          <Copy size={11} weight="bold" aria-hidden="true" className="shrink-0" />
                        </button>
                      ))}
                    </div>
                  )}

                  {validIds.length > 1 && (
                    <div className="flex flex-wrap gap-1.5">
                      {validIds.map((id) => {
                        const src = sources[id];
                        if (!src) return null;
                        return (
                          <GlanceSourceButton
                            key={id}
                            source={src}
                            onOpenMessage={onOpenMessage}
                            showUnread
                          />
                        );
                      })}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <div className="flex min-w-0 flex-wrap items-center gap-2 text-[12px] text-glaze-muted">
                      <span className="truncate font-medium">{item.senderSummary}</span>
                      {validIds.length > 1 && (
                        <span>· {t("glance.mailCount", { count: validIds.length })}</span>
                      )}
                    </div>

                    {unread && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={batch.isPending}
                        onClick={() =>
                          void batchOp(
                            validIds.filter((id) => !sources[id]?.isRead),
                            "mark_read",
                          )
                        }
                      >
                        <CheckCircle size={13} weight="bold" aria-hidden="true" />
                        {t("mailbox.markRead")}
                      </Button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </Tile>
      )}

      {/* 2. 了解一下 */}
      {report.normalItems.length > 0 && (
        <Tile
          tabIndex={-1}
          id="glance-section-normal"
          size="f"
          tone="white"
          className="flex flex-col gap-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="m-0 font-glaze-display text-[16px] font-extrabold text-glaze-ink">
              {t("glance.sections.normal")}
            </h2>
            <HueTag hue="sky" size="sm">
              {report.normalItems.length}
            </HueTag>
          </div>

          <ul className="m-0 flex list-none flex-col divide-y divide-glaze-divider rounded-inner bg-glaze-soft px-4 py-1">
            {report.normalItems.map((item) => {
              const validIds = item.messageIds.filter((id) => Boolean(sources[id]));
              const singleId = validIds.length === 1 ? validIds[0] : undefined;
              const chips = [
                [t("messages.detail.otp"), item.keyInfo.verificationCode],
                [t("messages.detail.amount"), item.keyInfo.amount],
                [t("messages.detail.deadline"), item.keyInfo.deadline],
                [t("messages.detail.tracking"), item.keyInfo.trackingNumber],
              ].filter((c): c is [string, string] => Boolean(c[1]));

              return (
                <li key={item.id} className="flex flex-col gap-1.5 py-3">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <HueTag hue={categoryHue(item.category)} size="sm">
                      {t(`domain.categories.${item.category}`)}
                    </HueTag>
                    {singleId ? (
                      <button
                        type="button"
                        onClick={() => onOpenMessage(singleId)}
                        className={cn(titleClass, "text-[13.5px]")}
                      >
                        <span className="min-w-0 [overflow-wrap:anywhere]">{item.title}</span>
                        <ArrowSquareOut
                          size={12}
                          weight="bold"
                          aria-hidden="true"
                          className="shrink-0 opacity-75"
                        />
                      </button>
                    ) : (
                      <span className="text-[13.5px] font-bold text-glaze-ink">{item.title}</span>
                    )}
                  </div>
                  <p className="m-0 text-[13px] text-glaze-label">{item.summary}</p>
                  {validIds.length > 1 && (
                    <div className="flex flex-wrap gap-1.5">
                      {validIds.map((id) => {
                        const src = sources[id];
                        if (!src) return null;
                        return (
                          <GlanceSourceButton key={id} source={src} onOpenMessage={onOpenMessage} />
                        );
                      })}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-2 text-[12px] text-glaze-muted">
                    <span>{item.senderSummary}</span>
                    {chips.map(([label, value]) => (
                      <button
                        key={`${label}-${value}`}
                        type="button"
                        onClick={() => copyKeyInfo(label, value)}
                        className={cn(
                          copyClass,
                          "bg-glaze-pill font-glaze-mono font-medium text-glaze-ink",
                        )}
                      >
                        <span className="min-w-0">
                          {label} {value}
                        </span>
                        <Copy size={11} weight="bold" aria-hidden="true" className="shrink-0" />
                      </button>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        </Tile>
      )}

      {/* 3. 可略过（默认收起成一行条，展开后显示各分组） */}
      {report.lowPriorityGroups.length > 0 && (
        <Tile
          tabIndex={-1}
          id="glance-section-low"
          size="f"
          tone="white"
          className="flex flex-col gap-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onLowExpandedChange(!lowExpanded)}
              aria-expanded={lowExpanded}
              className="glaze-focus inline-flex min-h-10 max-w-full cursor-pointer flex-wrap items-center gap-2 rounded-item px-2.5 py-1.5 text-left transition-colors enabled-hover:bg-glaze-soft pointer-coarse:min-h-11"
            >
              <CaretDown
                size={15}
                weight="bold"
                aria-hidden="true"
                className={cn(
                  "text-glaze-subtle transition-transform",
                  !lowExpanded && "-rotate-90",
                )}
              />
              <h2 className="m-0 font-glaze-display text-[15px] font-extrabold text-glaze-ink">
                {t("glance.sections.low")}
              </h2>
              <HueTag hue="periwinkle" tone="neutral" size="sm">
                {t("glance.mailCount", { count: lowTotalCount })}
              </HueTag>
            </button>

            {lowMessageIds.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {lowUnread.length > 0 && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={batch.isPending}
                    onClick={() => void batchOp(lowUnread, "mark_read")}
                  >
                    <CheckCircle size={13} weight="bold" aria-hidden="true" />
                    {t("glance.markNoiseRead", { count: lowUnread.length })}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={batch.isPending}
                  onClick={() => void batchOp(lowMessageIds, "archive")}
                >
                  <Archive size={13} weight="bold" aria-hidden="true" />
                  {t("glance.archiveNoise", { count: lowMessageIds.length })}
                </Button>
              </div>
            )}
          </div>

          {lowExpanded && (
            <div className="flex flex-col gap-2.5">
              {report.lowPriorityGroups.map((group) => {
                const validIds = group.messageIds.filter((id) => Boolean(sources[id]));
                return (
                  <div
                    key={group.messageIds.join(",")}
                    className="flex flex-col gap-2 rounded-inner bg-glaze-soft px-4 py-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <HueTag
                        hue={categoryHue(group.category)}
                        size="sm"
                        className="max-w-full whitespace-normal"
                      >
                        {group.label}
                      </HueTag>
                      <span className="text-[12px] font-semibold text-glaze-muted">
                        {t("glance.mailCount", { count: group.count })}
                      </span>
                    </div>
                    <p className="m-0 text-[13px] text-glaze-label">{group.summary}</p>
                    {validIds.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {validIds.map((id) => {
                          const src = sources[id];
                          if (!src) return null;
                          return (
                            <GlanceSourceButton
                              key={id}
                              source={src}
                              onOpenMessage={onOpenMessage}
                            />
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Tile>
      )}
    </div>
  );
}
