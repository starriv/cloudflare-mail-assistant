import { Flask } from "@phosphor-icons/react";
import type { Rules } from "@server/policy/schema";
import { RulesSchema } from "@server/policy/schema";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useRules, useSettings } from "@/api/queries";
import { AlertBannerCard } from "@/components/cards/alert-banner-card";
import { InfoTip } from "@/components/info-tip";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Fieldset, FieldsetLegend } from "@/components/ui/fieldset";
import { NumberField } from "@/components/ui/number-field";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { Textarea } from "@/components/ui/textarea";
import { Tile } from "@/components/ui/tile";
import { HistoryDialog } from "@/features/policy/history-dialog";
import { PolicyHeader } from "@/features/policy/policy-header";
import { SaveBar } from "@/features/policy/save-bar";
import { type FieldErrors, usePolicyDraft } from "@/features/policy/use-policy-draft";
import { CategoryTable } from "./category-table";
import { SenderRules } from "./sender-rules";
import { TestRunDialog } from "./test-run-dialog";

type RulesTab = "senders" | "categories" | "thresholds";

const toPercent = (r: number) => (Number.isFinite(r) ? Math.round(r * 100) : null);
const fromPercent = (p: number | null) => (p !== null && Number.isFinite(p) ? p / 100 : Number.NaN);

function tabForError(errs: FieldErrors): RulesTab | null {
  const keys = Object.keys(errs);
  if (keys.some((k) => k.startsWith("senderRules"))) return "senders";
  if (keys.some((k) => k.startsWith("categories") || k === "guidance")) return "categories";
  if (keys.length > 0) return "thresholds";
  return null;
}

export function RulesPage() {
  const { t } = useTranslation();
  const query = useRules();
  const settings = useSettings();
  const draft = usePolicyDraft("rules", query.data);
  const [tab, setTab] = useState<RulesTab>("senders");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [testOpen, setTestOpen] = useState(false);

  const draftValid = useMemo(
    () => (draft.draft ? RulesSchema.safeParse(draft.draft).success : false),
    [draft.draft],
  );

  if (query.isPending) {
    return (
      <Tile size="f" tone="white" className="items-center justify-center py-12">
        <p className="m-0 text-[14px] text-glaze-subtle">{t("rules.loading")}</p>
      </Tile>
    );
  }
  if (query.isError) {
    return (
      <AlertBannerCard
        tone="coral"
        title={t("rules.loadFailed")}
        description={query.error.message}
        actionLabel={t("common.retry")}
        onAction={() => query.refetch()}
      />
    );
  }
  const d = draft.draft;
  if (!d) return null;
  const set = <F extends keyof Rules>(key: F, value: Rules[F]) =>
    draft.update((r) => ({ ...r, [key]: value }));
  const e = draft.errors;
  const tiered = (settings.data?.data.classifierMode ?? "tiered") === "tiered";

  const tabs: SegmentedOption<RulesTab>[] = [
    { value: "senders", label: t("rules.tabSenders") },
    { value: "categories", label: t("rules.tabCategories") },
    { value: "thresholds", label: t("rules.tabThresholds") },
  ];

  return (
    <div className="flex flex-col gap-4">
      <PolicyHeader
        kind="rules"
        version={query.data.version}
        invalid={query.data.invalid}
        loadedFrom={draft.loadedFrom}
        onHistory={() => setHistoryOpen(true)}
        onDefaults={() => draft.load(query.data.defaults, t("policy.defaultLabel"))}
        leading={
          <SegmentedControl
            ariaLabel={t("rules.tabsAria")}
            size="sm"
            value={tab}
            options={tabs}
            onValueChange={setTab}
          />
        }
        actions={
          <Button variant="secondary" size="sm" onClick={() => setTestOpen(true)}>
            <Flask aria-hidden="true" size={15} weight="bold" />
            {t("rules.dryRun")}
          </Button>
        }
      />

      {tab === "senders" && (
        <Tile size="f" tone="white" aria-labelledby="h-sender-rules" className="gap-5">
          <header className="flex flex-col gap-1">
            <h2
              id="h-sender-rules"
              className="m-0 font-glaze-display text-[17.5px] font-extrabold text-glaze-ink"
            >
              {t("rules.sendersTitle")}
            </h2>
            <p className="m-0 text-[12.5px] text-glaze-muted">{t("rules.sendersDesc")}</p>
          </header>
          <SenderRules
            rules={d.senderRules}
            hits={query.data.hits}
            errors={e}
            onChange={(rules) => set("senderRules", rules)}
          />
        </Tile>
      )}

      {tab === "categories" && (
        <Tile size="f" tone="white" aria-labelledby="h-ai" className="gap-5">
          <header className="flex flex-col gap-1">
            <h2
              id="h-ai"
              className="m-0 font-glaze-display text-[17.5px] font-extrabold text-glaze-ink"
            >
              {t("rules.categoriesTitle")}
            </h2>
            <p className="m-0 text-[12.5px] text-glaze-muted">{t("rules.categoriesDesc")}</p>
          </header>

          <div className="flex flex-col gap-6">
            <Field invalid={Boolean(e.guidance)}>
              <div className="flex items-center justify-between gap-2">
                <FieldLabel htmlFor="rules-guidance">{t("rules.guidanceLabel")}</FieldLabel>
                <span className="text-[12px] text-glaze-subtle tabular-nums">
                  {d.guidance.length} / 1000
                </span>
              </div>
              <FieldDescription>{t("rules.guidanceDesc")}</FieldDescription>
              <Textarea
                id="rules-guidance"
                value={d.guidance}
                maxLength={1000}
                rows={3}
                surface="soft"
                aria-invalid={e.guidance ? true : undefined}
                placeholder={t("rules.guidancePlaceholder")}
                onChange={(ev) => set("guidance", ev.target.value)}
              />
              {e.guidance && (
                <p role="alert" className="m-0 text-[12px] font-medium text-glaze-danger-fg">
                  {e.guidance}
                </p>
              )}
            </Field>

            <CategoryTable
              categories={d.categories}
              errors={e}
              tiered={tiered}
              onChange={(c, patch) =>
                draft.update((r) => ({
                  ...r,
                  categories: { ...r.categories, [c]: { ...r.categories[c], ...patch } },
                }))
              }
            />
          </div>
        </Tile>
      )}

      {tab === "thresholds" && (
        <Tile size="f" tone="white" aria-labelledby="h-routing" className="gap-5">
          <header className="flex flex-col gap-1">
            <h2
              id="h-routing"
              className="m-0 font-glaze-display text-[17.5px] font-extrabold text-glaze-ink"
            >
              {t("rules.thresholdsTitle")}
            </h2>
            <p className="m-0 text-[12.5px] text-glaze-muted">{t("rules.thresholdsDesc")}</p>
          </header>

          <div className="flex flex-col gap-5">
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <NumberField
                  label={t("rules.quarantineThreshold")}
                  value={toPercent(d.quarantineMinConfidence)}
                  onValueChange={(v) => set("quarantineMinConfidence", fromPercent(v))}
                  unit="%"
                  min={0}
                  max={100}
                  step={5}
                  className="max-w-[220px]"
                />
                <span className="text-[12px] text-glaze-muted">
                  {t("rules.quarantineThresholdHint")}
                </span>
                {e.quarantineMinConfidence && (
                  <p role="alert" className="m-0 text-[12px] font-medium text-glaze-danger-fg">
                    {e.quarantineMinConfidence}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <NumberField
                  label={t("rules.escalationThreshold")}
                  value={toPercent(d.escalationConfidence)}
                  onValueChange={(v) => set("escalationConfidence", fromPercent(v))}
                  unit="%"
                  min={0}
                  max={100}
                  step={5}
                  disabled={!tiered}
                  className="max-w-[220px]"
                />
                <span className="text-[12px] text-glaze-muted">
                  {tiered ? t("rules.escalationThresholdHint") : t("rules.tieredOnlyHint")}
                </span>
                {e.escalationConfidence && (
                  <p role="alert" className="m-0 text-[12px] font-medium text-glaze-danger-fg">
                    {e.escalationConfidence}
                  </p>
                )}
              </div>
            </div>

            <Fieldset>
              <FieldsetLegend className="flex items-center gap-1.5">
                <span>{t("rules.overridesTitle")}</span>
                <InfoTip>{t("rules.overridesTip")}</InfoTip>
              </FieldsetLegend>
              <div className="flex flex-col gap-3">
                <Checkbox
                  checked={d.forwardVerification}
                  onCheckedChange={(checked) => set("forwardVerification", Boolean(checked))}
                  label={t("rules.forwardOtp")}
                />
                <Checkbox
                  checked={d.forwardHighImportance}
                  onCheckedChange={(checked) => set("forwardHighImportance", Boolean(checked))}
                  label={t("rules.forwardHigh")}
                />
                <Checkbox
                  checked={d.reviewHighImportance}
                  disabled={!tiered}
                  onCheckedChange={(checked) => set("reviewHighImportance", Boolean(checked))}
                  label={t("rules.reviewHigh")}
                />
              </div>
            </Fieldset>
          </div>
        </Tile>
      )}

      <SaveBar
        dirty={draft.dirty}
        saving={draft.saving}
        feedback={draft.feedback}
        onSave={(note) =>
          draft.submit(note, (errs) => {
            const target = tabForError(errs);
            if (target) setTab(target);
          })
        }
        onDiscard={draft.reset}
        onReloadLatest={() => {
          draft.clearFeedback();
          query.refetch();
        }}
      />
      <HistoryDialog
        kind="rules"
        open={historyOpen}
        currentVersion={query.data.version?.version ?? null}
        onClose={() => setHistoryOpen(false)}
        onLoad={draft.load}
      />
      <TestRunDialog
        open={testOpen}
        onClose={() => setTestOpen(false)}
        rules={d}
        invalid={!draftValid}
      />
    </div>
  );
}
