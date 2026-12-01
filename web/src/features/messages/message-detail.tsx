import { DownloadSimple, Trash } from "@phosphor-icons/react";
import type { DetailDto } from "@server/dashboard/contract";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "@/api/client";
import { useDeleteMessages, useMessage } from "@/api/queries";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Drawer } from "@/components/ui/drawer";
import { HueTag } from "@/components/ui/hue-tag";
import { StatusPill } from "@/components/ui/status-pill";
import { useToast } from "@/components/ui/toast";
import { resolveLocale } from "@/i18n";
import { formatPercent, useDateFormat } from "@/lib/format";
import { ACTION_STATUS, actionLabel, authLabel, categoryHue, pathLabel } from "@/lib/labels";
import { PRESS_CLASS } from "@/lib/motion";
import { senderOf } from "./message-table";

export function MessageDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const query = useMessage(id);
  const del = useDeleteMessages();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const title = query.data
    ? query.data.subject || t("common.noSubject")
    : query.isError
      ? t("messages.detail.loadFailed")
      : t("common.loading");

  async function confirmDelete() {
    if (!query.data) return;
    try {
      const res = await del.mutateAsync([query.data.id]);
      setConfirmOpen(false);
      onClose();
      toast({ title: t("messages.deleteSuccess", { count: res.deleted }), status: "normal" });
    } catch (err) {
      toast({
        title: t("messages.deleteFailed", {
          message: err instanceof Error ? err.message : String(err),
        }),
        status: "error",
      });
    }
  }

  return (
    <>
      <Drawer
        open={id !== ""}
        onOpenChange={(open) => {
          if (!open) {
            setConfirmOpen(false);
            onClose();
          }
        }}
        side="right"
        title={title}
        description={query.data ? senderOf(query.data) : undefined}
        footer={
          query.data ? (
            <div className="flex items-center gap-2.5">
              {query.data.hasRaw && (
                <a
                  href={api.rawUrl(query.data.id)}
                  download={`${query.data.id}.eml`}
                  className={`inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-glaze-cta px-5 text-[14px] font-semibold text-glaze-cta-fg no-underline hover:bg-glaze-cta-hover ${PRESS_CLASS}`}
                >
                  <DownloadSimple size={17} weight="bold" aria-hidden="true" />
                  {t("messages.detail.downloadRaw")}
                </a>
              )}
              <Button
                variant="danger"
                size="lg"
                onClick={() => setConfirmOpen(true)}
                disabled={del.isPending}
                className={query.data.hasRaw ? "shrink-0" : "w-full"}
              >
                <Trash size={16} weight="bold" aria-hidden="true" />
                {t("messages.delete")}
              </Button>
            </div>
          ) : undefined
        }
      >
        {query.data ? (
          <div className="flex flex-col gap-5">
            <DetailBody m={query.data} />
          </div>
        ) : query.isError ? (
          <p className="m-0 text-[14px] text-glaze-danger-fg">{query.error.message}</p>
        ) : (
          <p className="m-0 text-[14px] text-glaze-subtle" aria-live="polite">
            {t("messages.detail.loading")}
          </p>
        )}
      </Drawer>

      <Dialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!open && !del.isPending) setConfirmOpen(false);
        }}
        title={t("messages.deleteConfirmTitle")}
        description={t("messages.deleteConfirmDesc", { count: 1 })}
        footer={
          <div className="flex justify-end gap-2.5">
            <Button
              variant="secondary"
              onClick={() => setConfirmOpen(false)}
              disabled={del.isPending}
            >
              {t("messages.cancel")}
            </Button>
            <Button variant="danger" onClick={confirmDelete} disabled={del.isPending}>
              <Trash size={15} weight="bold" aria-hidden="true" />
              {del.isPending ? t("messages.deleting") : t("messages.delete")}
            </Button>
          </div>
        }
      />
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="m-0 text-[12px] font-bold tracking-wide text-glaze-subtle uppercase">
        {title}
      </h3>
      {children}
    </section>
  );
}

function DetailBody({ m }: { m: DetailDto }) {
  const { t, i18n } = useTranslation();
  const locale = resolveLocale(i18n.language);
  const fmt = useDateFormat();
  const facts: [string, string | null | undefined][] = [
    [t("messages.detail.otp"), m.keyInfo.verificationCode],
    [t("messages.detail.amount"), m.keyInfo.amount],
    [t("messages.detail.deadline"), m.keyInfo.deadline],
    [t("messages.detail.tracking"), m.keyInfo.trackingNumber],
  ];
  const shown = facts.filter((f): f is [string, string] => Boolean(f[1]));
  const steps = m.trace?.steps ?? [];

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {m.category && (
          <HueTag hue={categoryHue(m.category)}>{t(`domain.categories.${m.category}`)}</HueTag>
        )}
        <StatusPill status={ACTION_STATUS[m.action]}>{actionLabel(m.action)}</StatusPill>
        {m.importance === "high" && (
          <HueTag hue="peach">{t("messages.detail.highImportance")}</HueTag>
        )}
        {m.digested && <HueTag tone="neutral">{t("messages.detail.digested")}</HueTag>}
      </div>

      {m.summary && (
        <Section title={t("messages.detail.aiSummary")}>
          <p className="m-0 rounded-inner bg-glaze-soft p-4 text-[14px] leading-6 text-glaze-ink">
            {m.summary}
          </p>
        </Section>
      )}

      {shown.length > 0 && (
        <Section title={t("messages.detail.keyInfo")}>
          <dl className="m-0 grid grid-cols-2 gap-2.5">
            {shown.map(([label, value]) => (
              <div key={label} className="rounded-inner bg-glaze-active-bg px-3.5 py-3">
                <dt className="text-[11px] font-semibold text-glaze-active-icon">{label}</dt>
                <dd className="m-0 mt-0.5 font-glaze-mono text-[14px] font-bold text-glaze-active-fg tabular-nums [overflow-wrap:anywhere]">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </Section>
      )}

      <Section title={t("messages.detail.decision")}>
        <div className="rounded-inner bg-glaze-soft px-4 py-3 text-[13.5px] text-glaze-ink">
          <span className="font-semibold">{actionLabel(m.action)}</span> · {m.decisionReason}
        </div>
      </Section>

      <Section title={t("messages.detail.trace")}>
        <div className="rounded-inner bg-glaze-soft px-4 py-3 text-[13px] text-glaze-label">
          <div className="font-medium text-glaze-ink">
            {pathLabel(m.path)}
            {m.trace?.escalation
              ? ` · ${t("messages.detail.escalationReason", { reason: m.trace.escalation })}`
              : ""}
          </div>
          {steps.length > 0 && (
            <ol className="m-0 mt-2.5 flex list-none flex-col gap-2 p-0">
              {steps.map((st, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: step order is fixed
                <li key={i} className="flex flex-wrap items-center gap-2">
                  <span className="font-glaze-mono text-[12px] text-glaze-subtle">{i + 1}.</span>
                  <span className="font-medium text-glaze-ink">{pathLabel(st.classifier)}</span>
                  {st.ok ? (
                    <>
                      {st.category && (
                        <HueTag hue={categoryHue(st.category)} size="sm">
                          {t(`domain.categories.${st.category}`)}
                        </HueTag>
                      )}
                      {st.confidence != null && (
                        <span className="font-glaze-mono text-[12px] text-glaze-muted">
                          {t("messages.detail.confidence", {
                            value: formatPercent(st.confidence, locale),
                          })}
                        </span>
                      )}
                    </>
                  ) : (
                    <StatusPill status="error" size="sm">
                      {t("messages.detail.stepFailed", {
                        error: st.error || t("common.unknownError"),
                      })}
                    </StatusPill>
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>
      </Section>

      <Section title={t("messages.detail.metadata")}>
        <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-inner bg-glaze-soft p-4 text-[13px]">
          <dt className="font-medium text-glaze-muted">{t("messages.detail.from")}</dt>
          <dd className="m-0 text-glaze-ink [overflow-wrap:anywhere]">{senderOf(m)}</dd>
          <dt className="font-medium text-glaze-muted">{t("messages.detail.to")}</dt>
          <dd className="m-0 text-glaze-ink [overflow-wrap:anywhere]">{m.toAddress}</dd>
          <dt className="font-medium text-glaze-muted">{t("messages.detail.receivedAt")}</dt>
          <dd className="m-0 font-glaze-mono text-glaze-ink">{fmt.full(m.receivedAt)}</dd>
          <dt className="font-medium text-glaze-muted">{t("messages.detail.authResult")}</dt>
          <dd className="m-0 text-glaze-ink">
            {(["spf", "dkim", "dmarc"] as const)
              .map((k) => `${k.toUpperCase()} ${authLabel(m.auth[k])}`)
              .join(" · ")}
          </dd>
          {m.digestedAt && (
            <>
              <dt className="font-medium text-glaze-muted">{t("messages.detail.digestedAt")}</dt>
              <dd className="m-0 font-glaze-mono text-glaze-ink">{fmt.full(m.digestedAt)}</dd>
            </>
          )}
        </dl>
      </Section>

      {!m.hasRaw && (
        <p className="m-0 text-[12.5px] text-glaze-subtle">{t("messages.detail.noRaw")}</p>
      )}
    </>
  );
}
