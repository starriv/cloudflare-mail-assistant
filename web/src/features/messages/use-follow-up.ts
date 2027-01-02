import type { FollowUpStatus, V1MessageSummaryDto } from "@server/api/contract";
import { useTranslation } from "react-i18next";
import { ApiError, usePatchMessage, usePendingFollowUps } from "@/api";
import { useToast } from "@/components/ui/toast";

export function useFollowUp(filter?: FollowUpStatus | "") {
  const toast = useToast();
  const { t } = useTranslation();
  const pendingFollowUpIds = usePendingFollowUps();
  const patch = usePatchMessage((error) =>
    toast({
      title:
        error instanceof ApiError && error.status === 409
          ? t("mailbox.followUp.conflict")
          : t("common.actionFailed", { message: error.message }),
      status: "error",
    }),
  );

  async function changeFollowUp(message: V1MessageSummaryDto, followUp: FollowUpStatus) {
    const { id, followUp: previous } = message;
    if (previous === followUp || message.direction !== "inbound" || pendingFollowUpIds.has(id))
      return;
    const toastId = `follow-up-${id}`;
    toast.close(toastId);
    // Each request needs its own confirmation even when different rows are changed in quick succession.
    try {
      await patch.mutateAsync({ id, patch: { followUp, expectedFollowUp: previous } });
    } catch {
      // usePatchMessage reports the failure and revalidates the current state.
      return;
    }
    // When the control stays visible, its new state is the confirmation.
    // A filtered row disappears, so keep an undo action within reach.
    if (filter !== previous) return;
    const subject = message.subject.trim() || t("common.noSubject");
    toast({
      id: toastId,
      status: "normal",
      title: t(`mailbox.followUp.${followUp}`),
      description: subject.length > 60 ? `${subject.slice(0, 60)}…` : subject,
      actionLabel: t("mailbox.followUp.undo"),
      onAction: () =>
        patch.mutate({ id, patch: { followUp: previous, expectedFollowUp: followUp } }),
    });
  }

  return { changeFollowUp, pendingFollowUpIds };
}
