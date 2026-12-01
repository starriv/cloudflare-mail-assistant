import { CheckCircle, WarningCircle } from "@phosphor-icons/react";
import { cn } from "cn";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { SaveFeedback } from "./use-policy-draft";

export interface SaveBarProps {
  dirty: boolean;
  saving: boolean;
  feedback: SaveFeedback | null;
  onSave: (note: string) => Promise<boolean>;
  onDiscard: () => void;
  onReloadLatest: () => void;
}

export function SaveBar({
  dirty,
  saving,
  feedback,
  onSave,
  onDiscard,
  onReloadLatest,
}: SaveBarProps) {
  const { t } = useTranslation();
  const [note, setNote] = useState("");
  if (!dirty && !feedback) return null;

  const bad = feedback && feedback.kind !== "saved";
  return (
    <div className="sticky bottom-[max(16px,env(safe-area-inset-bottom))] z-30 rounded-overlay border border-glaze-line bg-glaze-popup/95 px-5 py-3.5 shadow-(--glaze-shadow-overlay) backdrop-blur-md">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
        <p
          aria-live="polite"
          className={cn(
            "m-0 inline-flex min-w-0 flex-1 basis-[220px] items-center gap-2 text-[14px] font-semibold",
            bad
              ? "text-glaze-danger-fg"
              : feedback?.kind === "saved"
                ? "text-glaze-ok-fg"
                : "text-glaze-ink",
          )}
        >
          {bad ? (
            <WarningCircle aria-hidden="true" size={18} weight="fill" className="shrink-0" />
          ) : feedback?.kind === "saved" ? (
            <CheckCircle aria-hidden="true" size={18} weight="fill" className="shrink-0" />
          ) : (
            <span className="h-2 w-2 shrink-0 rounded-full bg-glaze-accent" aria-hidden="true" />
          )}
          <span className="min-w-0">
            {feedback?.message ?? t("policy.unsavedChanges")}
            {feedback?.kind === "conflict" &&
              feedback.latest &&
              t("policy.conflictSuffix", {
                version: feedback.latest.version,
                by: feedback.latest.createdBy,
              })}
          </span>
        </p>

        {feedback?.kind === "conflict" && (
          <Button variant="secondary" size="sm" onClick={onReloadLatest}>
            {t("policy.reloadLatest")}
          </Button>
        )}

        {dirty && (
          <>
            <Input
              aria-label={t("policy.notePlaceholder")}
              placeholder={t("policy.notePlaceholder")}
              value={note}
              maxLength={100}
              inputSize="sm"
              surface="soft"
              onChange={(e) => setNote(e.target.value)}
              className="max-w-[260px] flex-1 basis-[160px]"
            />
            <Button variant="ghost" size="sm" onClick={onDiscard} disabled={saving}>
              {t("policy.discard")}
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={async () => {
                if (await onSave(note.trim())) setNote("");
              }}
              disabled={saving}
            >
              {saving ? t("policy.saving") : t("policy.save")}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
