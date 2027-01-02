import {
  ArrowCounterClockwise,
  CaretDown,
  CheckCircle,
  Flag,
  MinusCircle,
  Plus,
} from "@phosphor-icons/react";
import type { FollowUpStatus, V1MessageSummaryDto } from "@server/api/contract";
import { FOLLOW_UP_TRANSITIONS } from "@server/domain/message-state";
import { cn } from "cn";
import { useTranslation } from "react-i18next";
import { Menu } from "@/components/action-menu";

import { followUpActions } from "./selection-actions";

export const followUpIcons = {
  add: Flag,
  complete: CheckCircle,
  reopen: ArrowCounterClockwise,
  clear: MinusCircle,
};

export interface FollowUpProps {
  message: V1MessageSummaryDto;
  onChange: (message: V1MessageSummaryDto, status: FollowUpStatus) => void;
  disabled?: boolean;
  selecting?: boolean;
  detail?: boolean;
}

export function FollowUpControl({ message, onChange, disabled, selecting, detail }: FollowUpProps) {
  const { t } = useTranslation();
  if (message.direction !== "inbound") return null;
  const status = message.followUp;
  const subject = message.subject.trim() || t("common.noSubject");
  const pending = status === "pending";
  const caption = t(`mailbox.followUp.${status}`);
  const label =
    status === "none" ? t("mailbox.followUp.add") : `${t("mailbox.followUp.label")} · ${caption}`;
  const buttonClass = cn(
    "inline-flex min-h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-item px-2 text-[12.5px] font-medium text-glaze-muted transition-colors outline-none enabled-hover:bg-glaze-soft-hover enabled-hover:text-glaze-ink focus-visible:ring-2 focus-visible:ring-glaze-accent disabled:cursor-wait disabled:opacity-60 aria-expanded:bg-glaze-soft-hover pointer-coarse:min-h-10",
    detail && "rounded-full bg-glaze-soft px-3 text-[13px] text-glaze-ink",
    pending && "bg-glaze-warn-bg text-glaze-warn-fg enabled-hover:text-glaze-warn-fg",
  );
  if (selecting) {
    return (
      <span className={cn("px-2 text-xs text-glaze-muted", pending && "text-glaze-warn-fg")}>
        {status === "none" ? "—" : caption}
      </span>
    );
  }
  if (status === "none") {
    return (
      <button
        type="button"
        data-follow-up={status}
        className={buttonClass}
        disabled={disabled}
        aria-label={`${label} · ${subject}`}
        title={label}
        onClick={(event) => {
          event.stopPropagation();
          onChange(message, FOLLOW_UP_TRANSITIONS.follow_up.to);
        }}
      >
        <Plus size={14} weight="bold" aria-hidden="true" />
        {t("mailbox.followUp.shortAdd")}
      </button>
    );
  }

  const Icon = pending ? Flag : CheckCircle;
  return (
    <Menu
      align="start"
      trigger={
        <button
          type="button"
          data-follow-up={status}
          className={buttonClass}
          disabled={disabled}
          aria-label={`${label} · ${subject}`}
          title={label}
          onClick={(event) => event.stopPropagation()}
        >
          <Icon size={15} weight={pending ? "fill" : "bold"} aria-hidden="true" />
          {caption}
          <CaretDown size={12} weight="bold" aria-hidden="true" />
        </button>
      }
      items={followUpActions([message]).map(({ id, op }) => {
        const ActionIcon = followUpIcons[id];
        return {
          id,
          label: t(`mailbox.followUp.${id}`),
          icon: <ActionIcon size={16} aria-hidden="true" />,
          onSelect: () => onChange(message, FOLLOW_UP_TRANSITIONS[op].to),
        };
      })}
    />
  );
}
