import { Flask } from "@phosphor-icons/react";
import type { TestOutcome, TestRunResponse } from "@server/dashboard/contract";
import type { Rules } from "@server/policy/schema";
import { cn } from "cn";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMessages, useTestRun } from "@/api/queries";
import { InfoTip } from "@/components/info-tip";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { HueTag } from "@/components/ui/hue-tag";
import { Select } from "@/components/ui/select";
import { StatusPill } from "@/components/ui/status-pill";
import { resolveLocale } from "@/i18n";
import { formatPercent, useDateFormat } from "@/lib/format";
import { ACTION_STATUS, actionLabel, categoryHue, pathLabel } from "@/lib/labels";

const RECENT = { range: "30d", q: "", action: "", category: "", escalated: false } as const;

export interface TestRunDialogProps {
  open: boolean;
  onClose: () => void;
  rules: Rules;
  invalid: boolean;
}

export function TestRunDialog({ open, onClose, rules, invalid }: TestRunDialogProps) {
  const { t } = useTranslation();
  const fmt = useDateFormat();
  const messages = useMessages(RECENT, open);
  const items = (messages.data?.pages.flatMap((p) => p.items) ?? [])
    .filter((m) => m.hasRaw)
    .slice(0, 50);
  const [messageId, setMessageId] = useState("");
  const run = useTestRun();

  useEffect(() => {
    if (!messageId && items[0]) setMessageId(items[0].id);
  }, [items, messageId]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      maxWidth="580px"
      title={t("rules.testDialog.title")}
      description={t("rules.testDialog.desc")}
    >
      <div className="flex flex-col gap-4">
        {messages.isPending ? (
          <p className="m-0 py-4 text-center text-[13px] text-glaze-subtle">
            {t("rules.testDialog.loadingMails")}
          </p>
        ) : items.length === 0 ? (
          <p className="m-0 rounded-inner bg-glaze-soft px-4 py-4 text-[13px] text-glaze-muted">
            {t("rules.testDialog.noMails")}
          </p>
        ) : (
          <Field>
            <FieldLabel>{t("rules.testDialog.sampleLabel")}</FieldLabel>
            <Select
              ariaLabel={t("rules.testDialog.sampleLabel")}
              value={messageId}
              options={items.map((m) => ({
                value: m.id,
                label: `${fmt.short(m.receivedAt)} · ${m.subject || t("common.noSubject")}`,
              }))}
              onValueChange={(value) => {
                setMessageId(value);
                run.reset();
              }}
            />
          </Field>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="primary"
            disabled={!messageId || run.isPending || invalid}
            onClick={() => run.mutate({ messageId, rules })}
          >
            <Flask aria-hidden="true" size={16} weight="bold" />
            {run.isPending ? t("rules.testDialog.runningBtn") : t("rules.testDialog.runBtn")}
          </Button>
          {invalid ? (
            <span className="text-[13px] font-medium text-glaze-danger-fg">
              {t("rules.testDialog.fixErrorsFirst")}
            </span>
          ) : (
            <InfoTip>{t("rules.testDialog.tip")}</InfoTip>
          )}
        </div>

        <div aria-live="polite" className="flex flex-col gap-3">
          {run.isError && (
            <p
              role="alert"
              className="m-0 rounded-inner bg-glaze-danger-bg px-3.5 py-2.5 text-[13px] font-medium text-glaze-danger-fg"
            >
              {t("rules.testDialog.failed", { message: run.error.message })}
            </p>
          )}
          {run.data && <Comparison result={run.data} />}
        </div>
      </div>
    </Dialog>
  );
}

function Comparison({ result }: { result: TestRunResponse }) {
  const { t } = useTranslation();
  const { before, after } = result;
  const changed = before.action !== after.action || before.category !== after.category;
  return (
    <div className="flex flex-col gap-3 pt-1">
      <div className="flex items-center gap-2">
        <StatusPill status={changed ? "warning" : "normal"} size="sm">
          {changed ? t("rules.testDialog.changed") : t("rules.testDialog.unchanged")}
        </StatusPill>
        <span className="text-[12px] text-glaze-subtle tabular-nums">
          {t("rules.testDialog.duration", { seconds: (result.durationMs / 1000).toFixed(1) })}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <OutcomeCard title={t("rules.testDialog.before")} outcome={before} />
        <OutcomeCard title={t("rules.testDialog.after")} outcome={after} highlight={changed} />
      </div>

      {after.summary && (
        <div className="rounded-inner bg-glaze-soft px-3.5 py-2.5 text-[13px] text-glaze-ink">
          <span className="font-semibold text-glaze-label">
            {t("rules.testDialog.summaryPrefix")}
          </span>
          {after.summary}
        </div>
      )}
      {after.trace?.escalation && (
        <p className="m-0 text-[12px] text-glaze-muted">
          {t("rules.testDialog.escalationPrefix", { reason: after.trace.escalation })}
        </p>
      )}
      {after.error && (
        <p
          role="alert"
          className="m-0 rounded-inner bg-glaze-danger-bg px-3.5 py-2.5 text-[13px] text-glaze-danger-fg"
        >
          {t("rules.testDialog.aiError", { error: after.error })}
        </p>
      )}
    </div>
  );
}

function OutcomeCard({
  title,
  outcome,
  highlight,
}: {
  title: string;
  outcome: Pick<TestOutcome, "action" | "reason" | "category" | "confidence" | "path"> &
    Partial<Pick<TestOutcome, "senderRule">>;
  highlight?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const locale = resolveLocale(i18n.language);
  return (
    <section
      className={cn(
        "flex flex-col gap-2 rounded-inner p-3.5",
        highlight ? "bg-glaze-warn-bg ring-1 ring-(--glaze-peach-500)/55" : "bg-glaze-soft",
      )}
    >
      <h3 className="m-0 text-[11px] font-bold tracking-[0.04em] text-glaze-subtle uppercase">
        {title}
      </h3>
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusPill status={ACTION_STATUS[outcome.action]} size="sm">
          {actionLabel(outcome.action)}
        </StatusPill>
        {outcome.category && (
          <HueTag hue={categoryHue(outcome.category)} size="sm">
            {t(`domain.categories.${outcome.category}`)}
          </HueTag>
        )}
      </div>
      <p className="m-0 text-[13px] leading-relaxed text-glaze-ink">{outcome.reason}</p>
      <p className="m-0 text-[11.5px] text-glaze-muted">
        {pathLabel(outcome.path)}
        {outcome.confidence != null &&
          ` · ${t("messages.detail.confidence", { value: formatPercent(outcome.confidence, locale) })}`}
        {outcome.senderRule &&
          ` · ${t("rules.testDialog.hitRule", { label: outcome.senderRule.label })}`}
      </p>
    </section>
  );
}
