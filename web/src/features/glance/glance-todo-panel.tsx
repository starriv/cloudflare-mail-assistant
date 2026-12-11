import { ArrowCounterClockwise, ArrowSquareOut, CheckSquare, X } from "@phosphor-icons/react";
import type { GlanceTodoDto, GlanceTodoStatus } from "@server/api/contract";
import { cn } from "cn";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useBatchMessages, usePatchGlanceTodo } from "@/api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { HueTag } from "@/components/ui/hue-tag";
import { Progress } from "@/components/ui/progress";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { Tile } from "@/components/ui/tile";
import { useToast } from "@/components/ui/toast";

type TodoFilter = "open" | "done" | "all";

export interface GlanceTodoPanelProps {
  todos: GlanceTodoDto[];
  onOpenMessage: (id: string) => void;
}

export function GlanceTodoPanel({ todos, onOpenMessage }: GlanceTodoPanelProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const patchTodo = usePatchGlanceTodo();
  const batch = useBatchMessages();
  const [filter, setFilter] = useState<TodoFilter>("open");

  const openCount = useMemo(() => todos.filter((item) => item.status === "open").length, [todos]);
  const doneCount = useMemo(() => todos.filter((item) => item.status === "done").length, [todos]);
  const activeTotal = openCount + doneCount;

  const visibleTodos = useMemo(() => {
    if (filter === "open") return todos.filter((item) => item.status === "open");
    if (filter === "done") return todos.filter((item) => item.status !== "open");
    return todos;
  }, [filter, todos]);

  const filterOptions: SegmentedOption<TodoFilter>[] = [
    { value: "open", label: `${t("glance.todo.filterOpen")} ${openCount}` },
    { value: "done", label: `${t("glance.todo.filterDone")} ${todos.length - openCount}` },
    { value: "all", label: t("glance.todo.filterAll") },
  ];

  async function updateStatus(todo: GlanceTodoDto, nextStatus: GlanceTodoStatus) {
    try {
      await patchTodo.mutateAsync({ id: todo.id, status: nextStatus });
      if (nextStatus === "done") {
        const unreadIds = todo.sources.filter((s) => !s.isRead).map((s) => s.id);
        if (unreadIds.length > 0) {
          toast({
            title: t("glance.todo.completedToast"),
            description: t("glance.todo.markRelatedReadHint", { count: unreadIds.length }),
            status: "normal",
            actionLabel: t("mailbox.markRead"),
            onAction: () => {
              void batch.mutateAsync({ ids: unreadIds, op: "mark_read" }).catch((err) => {
                toast({
                  title: t("glance.actionFailed", {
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
    <Tile size="f" tone="white" className="flex flex-col gap-4 lg:sticky lg:top-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CheckSquare
            size={18}
            weight="duotone"
            className="text-glaze-active-icon"
            aria-hidden="true"
          />
          <h2 className="m-0 font-glaze-display text-[16px] font-extrabold text-glaze-ink">
            {t("glance.todo.title")}
          </h2>
        </div>
        <span className="font-glaze-mono text-[12.5px] font-bold text-glaze-muted tabular-nums">
          {doneCount} / {activeTotal}
        </span>
      </div>

      {activeTotal > 0 && (
        <Progress value={doneCount} max={activeTotal} hue="periwinkle" height="sm" />
      )}

      <div className="max-w-full overflow-x-auto pb-0.5">
        <SegmentedControl
          ariaLabel={t("glance.todo.filterAria")}
          size="sm"
          value={filter}
          options={filterOptions}
          onValueChange={setFilter}
        />
      </div>

      {visibleTodos.length === 0 ? (
        <div className="rounded-inner bg-glaze-soft px-4 py-8 text-center text-[13px] text-glaze-muted">
          {filter === "open" ? t("glance.todo.emptyOpen") : t("glance.todo.emptyList")}
        </div>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
          {visibleTodos.map((todo) => {
            const isOpen = todo.status === "open";
            const isDone = todo.status === "done";
            const validSources = todo.sources;

            return (
              <li
                key={todo.id}
                className={cn(
                  "flex flex-col gap-2 rounded-inner border p-3.5 transition-colors",
                  isOpen
                    ? "border-glaze-line/70 bg-glaze-soft"
                    : "border-glaze-divider/60 bg-glaze-soft/50 opacity-75",
                )}
              >
                <div className="flex items-start gap-2.5">
                  <div className="pt-0.5">
                    <Checkbox
                      checked={isDone}
                      disabled={patchTodo.isPending}
                      onCheckedChange={(checked) =>
                        void updateStatus(todo, checked ? "done" : "open")
                      }
                      aria-label={todo.title}
                    />
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span
                      className={cn(
                        "text-[13.5px] leading-snug font-semibold text-glaze-ink",
                        !isOpen && "line-through text-glaze-muted",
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
                </div>

                {validSources.length > 1 && (
                  <div className="flex flex-wrap gap-1.5 pl-7">
                    {validSources.map((src) => (
                      <button
                        key={src.id}
                        type="button"
                        onClick={() => onOpenMessage(src.id)}
                        className="inline-flex max-w-full cursor-pointer items-center gap-1 rounded-full bg-glaze-card px-2.5 py-0.5 text-[11.5px] text-glaze-ink hover:bg-glaze-active-bg"
                      >
                        <span className="truncate">{src.subject || t("common.noSubject")}</span>
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pl-7">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <HueTag hue={todo.priority === "high" ? "coral" : "peach"} size="sm">
                      {t(`glance.todo.priority.${todo.priority}`)}
                    </HueTag>
                    {todo.dueAt && (
                      <HueTag hue="lilac" tone="neutral" size="sm">
                        {todo.dueAt}
                      </HueTag>
                    )}
                    {todo.status === "dismissed" && (
                      <HueTag hue="periwinkle" tone="neutral" size="sm">
                        {t("glance.todo.dismissedBadge")}
                      </HueTag>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    {validSources.length === 1 && validSources[0] && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          if (validSources[0]) onOpenMessage(validSources[0].id);
                        }}
                      >
                        <ArrowSquareOut size={13} weight="bold" aria-hidden="true" />
                        {t("glance.viewMail")}
                      </Button>
                    )}
                    {isOpen ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={t("glance.todo.dismiss")}
                        disabled={patchTodo.isPending}
                        onClick={() => void updateStatus(todo, "dismissed")}
                        className="text-glaze-subtle hover:text-glaze-ink"
                      >
                        <X size={13} weight="bold" aria-hidden="true" />
                        {t("glance.todo.dismiss")}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={patchTodo.isPending}
                        onClick={() => void updateStatus(todo, "open")}
                      >
                        <ArrowCounterClockwise size={13} weight="bold" aria-hidden="true" />
                        {t("glance.todo.reopen")}
                      </Button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Tile>
  );
}
