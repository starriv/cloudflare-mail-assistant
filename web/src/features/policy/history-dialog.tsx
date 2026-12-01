import type { PolicyData, PolicyKind } from "@server/policy/schema";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/api/client";
import { useVersions } from "@/api/queries";
import { InfoTip } from "@/components/info-tip";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { HueTag } from "@/components/ui/hue-tag";
import { useDateFormat } from "@/lib/format";

export interface HistoryDialogProps<K extends PolicyKind> {
  kind: K;
  open: boolean;
  currentVersion: number | null;
  onClose: () => void;
  onLoad: (data: PolicyData[K], label: string) => void;
}

export function HistoryDialog<K extends PolicyKind>({
  kind,
  open,
  currentVersion,
  onClose,
  onLoad,
}: HistoryDialogProps<K>) {
  const { t } = useTranslation();
  const versions = useVersions(kind, open);
  const fmt = useDateFormat();
  const [loading, setLoading] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load(v: number) {
    setLoading(v);
    setError(null);
    try {
      const res = await api.version(kind, v);
      if (!res.data) {
        setError(t("policy.versionInvalid", { version: v }));
        return;
      }
      onLoad(res.data, t("policy.versionLabel", { version: v }));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(null);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      maxWidth="540px"
      title={
        <span className="inline-flex items-center gap-1.5">
          <span>{t("policy.historyTitle")}</span>
          <InfoTip>{t("policy.historyTip")}</InfoTip>
        </span>
      }
      description={t("policy.historyDesc")}
    >
      <div className="flex flex-col gap-3">
        {error && (
          <p
            role="alert"
            className="m-0 rounded-inner bg-glaze-danger-bg px-3.5 py-2.5 text-[13px] font-medium text-glaze-danger-fg"
          >
            {error}
          </p>
        )}
        {versions.isPending ? (
          <p className="m-0 py-6 text-center text-[13px] text-glaze-subtle" aria-live="polite">
            {t("common.loading")}
          </p>
        ) : versions.isError ? (
          <p className="m-0 rounded-inner bg-glaze-danger-bg px-3.5 py-2.5 text-[13px] text-glaze-danger-fg">
            {t("policy.readFailed", { message: versions.error.message })}
          </p>
        ) : versions.data.items.length === 0 ? (
          <p className="m-0 py-6 text-center text-[13px] text-glaze-subtle">
            {t("policy.historyEmpty")}
          </p>
        ) : (
          <ol className="m-0 flex max-h-96 list-none flex-col gap-2 overflow-y-auto p-0">
            {versions.data.items.map((v) => (
              <li
                key={v.version}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-inner bg-glaze-soft px-4 py-3"
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-glaze-display text-[14px] font-bold text-glaze-ink tabular-nums">
                      {t("policy.activeVersion", { version: v.version })}
                    </span>
                    {v.version === currentVersion && (
                      <HueTag hue="mint" size="xs">
                        {t("policy.currentBadge")}
                      </HueTag>
                    )}
                  </div>
                  <span className="truncate text-[12px] text-glaze-muted">
                    {v.createdBy} · {fmt.full(v.createdAt)}
                    {v.note && ` · ${v.note}`}
                  </span>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => load(v.version)}
                  disabled={loading !== null}
                  aria-label={t("policy.loadAria", { version: v.version })}
                >
                  {loading === v.version ? t("policy.loadingBtn") : t("policy.loadBtn")}
                </Button>
              </li>
            ))}
          </ol>
        )}
      </div>
    </Dialog>
  );
}
