import { ArrowCounterClockwise, CheckCircle, CheckSquare, X } from "@phosphor-icons/react";
import type { GlanceTodoDto, GlanceTodoStatus } from "@server/api/contract";
import { cn } from "cn";
import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useBatchMessages, usePatchGlanceTodo } from "@/api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { HueTag } from "@/components/ui/hue-tag";
import { Tile } from "@/components/ui/tile";
import { useToast } from "@/components/ui/toast";
import { GlanceSourceButton } from "./glance-source-button";

export interface GlanceTodoPanelProps {
  todos: GlanceTodoDto[];
  onOpenMessage: (id: string) => void;
}

export function GlanceTodoPanel({ todos, onOpenMessage }: GlanceTodoPanelProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const patchTodo = usePatchGlanceTodo();
  const batch = useBatchMessages();
  const [showClosed, setShowClosed] = useState(false);

  const openTodos = useMemo(() => todos.filter((item) => item.status === "open"), [todos]);
  const closedTodos = useMemo(() => todos.filter((item) => item.status !== "open"), [todos]);
  const viewingClosed = showClosed && closedTodos.length > 0;
  const heading = useRef<HTMLHeadingElement>(null);
  const visibleTodos = viewingClosed ? closedTodos : openTodos;

  async function updateStatus(todo: GlanceTodoDto, nextStatus: GlanceTodoStatus) {
    try {
      if (patchTodo.isPending) return;
      const { todo: updated } = await patchTodo.mutateAsync({ id: todo.id, status: nextStatus });
      if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
      if (nextStatus === "open") {
        setShowClosed(false);
        toast({ title: t("glance.todo.restoredToast"), status: "normal" });
      } else if (nextStatus === "dismissed") {
        toast({
          title: t("glance.todo.dismissedToast"),
          status: "normal",
          actionLabel: t("glance.todo.reopen"),
          onAction: () => void updateStatus(updated, "open"),
        });
      } else {
        const unreadIds = updated.sources.filter((s) => !s.isRead).map((s) => s.id);
        if (unreadIds.length > 0) {
          toast({
            title: t("glance.todo.completedToast"),
            description: t("glance.todo.markRelatedReadHint", { count: unreadIds.length }),
            status: "normal",
            actionLabel: t("mailbox.markRead"),
            onAction: () => {
              void batch
                .mutateAsync({ ids: unreadIds, op: "mark_read" })
                .then((res) =>
                  toast({
                    title: t("messages.batchResult.mark_read", { count: res.affected }),
                    status: "normal",
                  }),
                )
                .catch((err) => {
                  toast({
                    title: t("common.actionFailed", {
                      message: err instanceof Error ? err.message : String(err),
                    }),
                    status: "error",
                  });
                });
            },
          });
        } else {
          toast({ title: t("glance.todo.completedToast"), status: "normal" });
        }
      }
    } catch (err) {
      toast({
        title: t("glance.todo.updateFailed", {
          message: err instanceof Error ? err.message : String(err),
        }),
        status: "error",
      });
    }
  }

  return (
    <Tile size="f" tone="white" className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CheckSquare
            size={18}
            weight="duotone"
            className="text-glaze-active-icon"
            aria-hidden="true"
          />
          <h2
            ref={heading}
            tabIndex={-1}
            className="m-0 font-glaze-display text-[16px] font-extrabold text-glaze-ink"
          >
            {viewingClosed ? t("glance.todo.closedTitle") : t("glance.todo.title")}
          </h2>
          {visibleTodos.length > 0 && (
            <HueTag hue="periwinkle" size="sm">
              {visibleTodos.length}
            </HueTag>
          )}
        </div>

        {closedTodos.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setShowClosed(!viewingClosed)}
          >
            {viewingClosed
              ? t("glance.todo.showOpen")
              : t("glance.todo.showClosed", { count: closedTodos.length })}
          </Button>
        )}
      </div>

      <p className="m-0 text-xs text-glaze-muted">{t("glance.todo.scope")}</p>
      {visibleTodos.length === 0 ? (
        <div className="rounded-inner bg-glaze-soft px-4 py-8 text-center text-[13px] text-glaze-muted">
          {t("glance.todo.emptyOpen")}
        </div>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
          {visibleTodos.map((todo) => {
            const isOpen = todo.status === "open";
            const isDone = todo.status === "done";
            const validSources = todo.sources;
            const singleSource = validSources.length === 1 ? validSources[0] : undefined;
            const hasMetaRow =
              todo.priority === "high" ||
              Boolean(todo.dueAt) ||
              todo.status === "dismissed" ||
              Boolean(singleSource);

            return (
              <li
                key={todo.id}
                className={cn(
                  "flex flex-col gap-2 rounded-inner border p-3.5 transition-colors",
                  isOpen
                    ? "border-glaze-line/70 bg-glaze-soft"
                    : "border-glaze-divider/60 bg-glaze-soft/50",
                )}
              >
                <div className="flex items-start gap-2.5">
                  <div className="flex min-h-8 items-center">
                    {isOpen ? (
                      <Checkbox
                        disabled={patchTodo.isPending}
                        onCheckedChange={() => void updateStatus(todo, "done")}
                        title={t("glance.todo.complete")}
                        aria-label={`${t("glance.todo.complete")} · ${todo.title}`}
                      />
                    ) : isDone ? (
                      <CheckCircle
                        size={20}
                        weight="fill"
                        className="text-glaze-ok-fg"
                        aria-label={t("glance.todo.done")}
                      />
                    ) : (
                      <X size={20} aria-hidden="true" className="text-glaze-muted" />
                    )}
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col gap-1 pt-1.5">
                    <span
                      className={cn(
                        "text-[13.5px] leading-snug font-semibold text-glaze-ink",
                        isDone && "line-through text-glaze-muted",
                      )}
                    >
                      {todo.title}
                    </span>
                    {todo.detail && (
                      <p className="m-0 text-[12.5px] leading-relaxed text-glaze-muted">
                        {todo.detail}
                      </p>
                    )}
                  </div>
                  {isOpen ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`${t("glance.todo.dismiss")} · ${todo.title}`}
                      disabled={patchTodo.isPending}
                      onClick={() => void updateStatus(todo, "dismissed")}
                      className="px-2 text-glaze-muted"
                    >
                      <X className="max-sm:hidden" size={13} weight="bold" aria-hidden="true" />
                      {t("glance.todo.dismiss")}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`${t("glance.todo.reopen")} · ${todo.title}`}
                      disabled={patchTodo.isPending}
                      onClick={() => void updateStatus(todo, "open")}
                      className="px-2 text-glaze-muted"
                    >
                      <ArrowCounterClockwise
                        className="max-sm:hidden"
                        size={13}
                        weight="bold"
                        aria-hidden="true"
                      />
                      {t("glance.todo.reopen")}
                    </Button>
                  )}
                </div>

                {validSources.length > 1 && (
                  <div className="flex flex-wrap gap-1.5 pl-7">
                    {validSources.map((src) => (
                      <GlanceSourceButton key={src.id} source={src} onOpenMessage={onOpenMessage} />
                    ))}
                  </div>
                )}

                {hasMetaRow && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pl-7">
                    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
                      {todo.priority === "high" && (
                        <HueTag hue="coral" size="sm">
                          {t("glance.todo.priority.high")}
                        </HueTag>
                      )}
                      {todo.dueAt && (
                        <HueTag
                          hue="lilac"
                          tone="neutral"
                          size="sm"
                          className="max-w-full whitespace-normal"
                        >
                          {todo.dueAt}
                        </HueTag>
                      )}
                      {todo.status === "dismissed" && (
                        <HueTag hue="periwinkle" tone="neutral" size="sm">
                          {t("glance.todo.dismissedBadge")}
                        </HueTag>
                      )}
                    </div>

                    {singleSource && (
                      <GlanceSourceButton
                        source={singleSource}
                        onOpenMessage={onOpenMessage}
                        standalone
                      />
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Tile>
  );
}
