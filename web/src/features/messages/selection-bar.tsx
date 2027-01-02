import {
  Archive,
  CaretDown,
  EnvelopeSimple,
  EnvelopeSimpleOpen,
  Trash,
} from "@phosphor-icons/react";
import { MAIL_BATCH_LIMIT } from "@server/api/contract";
import { useTranslation } from "react-i18next";
import { Menu, type MenuItemConfig } from "@/components/action-menu";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { followUpIcons } from "./follow-up";
import { MailActions } from "./mail-actions";
import { followUpActions, selectionActions } from "./selection-actions";
import type { useMailSelection } from "./use-mail-selection";

export function SelectionBar({
  selected,
  isMobile,
  inbound,
  batch,
  onClear,
  onLimit,
  onDelete,
}: ReturnType<typeof useMailSelection>["bar"] & { inbound: boolean }) {
  const { t } = useTranslation();
  const toast = useToast();
  const pending = batch.isPending;
  if (!selected.length) return null;
  const overLimit = selected.length > MAIL_BATCH_LIMIT;
  const { read, archive } = selectionActions(selected);
  const followUp = inbound ? followUpActions(selected) : [];
  async function run({ op, ids }: typeof read | typeof archive | (typeof followUp)[number]) {
    if (!ids.length || pending || overLimit) return;
    try {
      const expectedFollowUpById =
        op === "clear_follow_up"
          ? Object.fromEntries(
              selected.flatMap(({ id, followUp }) =>
                followUp === "none" ? [] : [[id, followUp] as const],
              ),
            )
          : undefined;
      const res = await batch.mutateAsync({ ids, op, expectedFollowUpById });
      onClear();
      const skipped = ids.length - res.affected;
      toast({
        title: t(`messages.batchResult.${op}`, { count: res.affected }),
        description: skipped > 0 ? t("messages.batchSkipped", { count: skipped }) : undefined,
        status: skipped > 0 ? "warning" : "normal",
      });
    } catch (error) {
      toast({
        title: t("common.actionFailed", {
          message: error instanceof Error ? error.message : String(error),
        }),
        status: "error",
      });
    }
  }
  const ReadIcon = read.op === "mark_read" ? EnvelopeSimpleOpen : EnvelopeSimple;
  function actionLabel(label: string, ids: string[]) {
    return ids.length < selected.length ? `${label} (${ids.length})` : label;
  }
  const followUpItems: MenuItemConfig[] = followUp.map((action, index) => {
    const Icon = followUpIcons[action.id];
    return {
      id: action.id,
      label: actionLabel(t(`mailbox.followUp.${action.id}`), action.ids),
      icon: <Icon size={16} weight="bold" aria-hidden="true" />,
      separatorBefore: isMobile && index === 0,
      onSelect: () => void run(action),
    };
  });
  const actions: MenuItemConfig[] = [];
  if (!isMobile && followUpItems.length === 1) actions.push(...followUpItems);
  if (inbound) {
    actions.push({
      id: read.op,
      label: actionLabel(
        t(read.op === "mark_read" ? "mailbox.markRead" : "mailbox.markUnread"),
        read.ids,
      ),
      icon: <ReadIcon size={16} weight="bold" aria-hidden="true" />,
      onSelect: () => void run(read),
    });
  }
  actions.push(
    {
      id: archive.op,
      label: actionLabel(
        t(archive.op === "archive" ? "mailbox.archive" : "mailbox.unarchive"),
        archive.ids,
      ),
      icon: <Archive size={16} weight="bold" aria-hidden="true" />,
      onSelect: () => void run(archive),
    },
    ...(isMobile ? followUpItems : []),
    {
      id: "delete",
      label: t("messages.deleteSelected"),
      icon: <Trash size={16} weight="bold" aria-hidden="true" />,
      danger: true,
      separatorBefore: true,
      onSelect: onDelete,
    },
  );
  return (
    <div
      data-mail-selection=""
      data-over-limit={overLimit || undefined}
      className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 rounded-inner border border-glaze-line bg-glaze-popup px-3 py-2 shadow-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <span role="status" className="text-[13px] font-semibold text-glaze-ink">
          {t("messages.selectedCount", { count: selected.length })}
        </span>
        <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={onClear}>
          {t(isMobile ? "messages.cancel" : "messages.clearSelection")}
        </Button>
      </div>
      {overLimit ? (
        <div className="flex flex-wrap items-center gap-2">
          <span role="alert" className="text-xs font-medium text-glaze-danger-fg">
            {t("messages.batchLimit", { limit: MAIL_BATCH_LIMIT })}
          </span>
          <Button type="button" size="sm" variant="secondary" onClick={onLimit}>
            {t("messages.keepFirst", { limit: MAIL_BATCH_LIMIT })}
          </Button>
        </div>
      ) : isMobile ? (
        <MailActions items={actions} pending={pending} />
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          {followUpItems.length > 1 && (
            <Menu
              align="end"
              items={followUpItems}
              trigger={
                <Button type="button" variant="secondary" size="sm" disabled={pending}>
                  {t("mailbox.followUp.label")}
                  <CaretDown weight="bold" size={14} aria-hidden="true" />
                </Button>
              }
            />
          )}
          {actions.map((action) => (
            <Button
              key={action.id}
              type="button"
              variant={action.danger ? "danger" : "secondary"}
              size="sm"
              disabled={pending}
              onClick={action.onSelect}
            >
              {action.icon}
              {action.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
