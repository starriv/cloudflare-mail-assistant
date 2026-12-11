import { Flask } from "@phosphor-icons/react";
import type { RulesResponse } from "@server/dashboard/contract";
import { type Rules, RulesSchema, type Settings } from "@server/policy/schema";
import type { UseQueryResult } from "@tanstack/react-query";
import { type ReactNode, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertBannerCard } from "@/components/cards/alert-banner-card";
import { InfoTip } from "@/components/info-tip";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Fieldset, FieldsetLegend } from "@/components/ui/fieldset";
import { Input } from "@/components/ui/input";
import { NumberField } from "@/components/ui/number-field";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { Tile } from "@/components/ui/tile";
import type { FieldErrors, PolicyDraft } from "@/features/policy/use-policy-draft";
import { CategoryTable } from "@/features/rules/category-table";
import { SenderRules } from "@/features/rules/sender-rules";
import { TestRunDialog } from "@/features/rules/test-run-dialog";
import type { AiTab } from "./settings-sections";

const toNumber = (v: number | null) => (v !== null && Number.isFinite(v) ? v : Number.NaN);
const toPercent = (r: number) => (Number.isFinite(r) ? Math.round(r * 100) : null);
const fromPercent = (p: number | null) => (p !== null && Number.isFinite(p) ? p / 100 : Number.NaN);

export interface AiSettingsPanelProps {
  tab: AiTab;
  onTabChange: (tab: AiTab) => void;
  settings: Settings;
  settingsErrors: FieldErrors;
  onSettingsChange: <F extends keyof Settings>(key: F, value: Settings[F]) => void;
  rulesQuery: UseQueryResult<RulesResponse>;
  rulesDraft: PolicyDraft<"rules">;
  headerMeta?: ReactNode;
}

export function AiSettingsPanel({
  tab,
  onTabChange,
  settings,
  settingsErrors,
  onSettingsChange,
  rulesQuery,
  rulesDraft,
  headerMeta,
}: AiSettingsPanelProps) {
  const { t } = useTranslation();
  const [testOpen, setTestOpen] = useState(false);

  const r = rulesDraft.draft;
  const re = rulesDraft.errors;
  const tiered = settings.classifierMode === "tiered";

  const draftValid = useMemo(() => (r ? RulesSchema.safeParse(r).success : false), [r]);

  const setRule = <F extends keyof Rules>(key: F, value: Rules[F]) =>
    rulesDraft.update((prev) => ({ ...prev, [key]: value }));

  const modeOptions: SegmentedOption<Settings["classifierMode"]>[] = [
    { value: "tiered", label: t("settings.modeTiered") },
    { value: "llm", label: t("settings.modeLlm") },
    { value: "clairic", label: t("settings.modeClairic") },
  ];

  const tabs: SegmentedOption<AiTab>[] = [
    { value: "models", label: t("settings.aiTabModels") },
    { value: "senders", label: t("rules.tabSenders") },
    { value: "categories", label: t("rules.tabCategories") },
    { value: "thresholds", label: t("rules.tabThresholds") },
  ];

  return (
    <>
      <Tile size="f" tone="white" aria-labelledby="h-ai-settings" className="gap-5">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2
              id="h-ai-settings"
              className="m-0 font-glaze-display text-[17.5px] font-extrabold text-glaze-ink"
            >
              {t("settings.nav.ai")}
            </h2>
            <p className="m-0 text-[12.5px] text-glaze-muted">{t("settings.aiDesc")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {headerMeta}
            <Button variant="secondary" size="sm" disabled={!r} onClick={() => setTestOpen(true)}>
              <Flask aria-hidden="true" size={14} weight="bold" />
              {t("rules.dryRun")}
            </Button>
          </div>
        </header>

        <div className="max-w-full overflow-x-auto pb-0.5">
          <SegmentedControl
            ariaLabel={t("rules.tabsAria")}
            size="sm"
            value={tab}
            options={tabs}
            onValueChange={onTabChange}
          />
        </div>

        {tab === "models" && (
          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1.5">
                <span className="text-[13px] font-semibold text-glaze-ink">
                  {t("settings.classifierMode")}
                </span>
                <InfoTip>{t("settings.classifierTip")}</InfoTip>
              </div>
              <div className="max-w-full overflow-x-auto pb-0.5">
                <SegmentedControl
                  ariaLabel={t("settings.classifierMode")}
                  value={settings.classifierMode}
                  options={modeOptions}
                  onValueChange={(v) => onSettingsChange("classifierMode", v)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Field invalid={Boolean(settingsErrors.llmModel)}>
                <FieldLabel htmlFor="settings-llm-model">{t("settings.llmModel")}</FieldLabel>
                <Input
                  id="settings-llm-model"
                  value={settings.llmModel}
                  onChange={(ev) => onSettingsChange("llmModel", ev.target.value)}
                  list="llm-models"
                  spellCheck={false}
                  aria-invalid={settingsErrors.llmModel ? true : undefined}
                />
                {settingsErrors.llmModel && (
                  <p role="alert" className="m-0 text-[12px] font-medium text-glaze-danger-fg">
                    {settingsErrors.llmModel}
                  </p>
                )}
              </Field>

              <Field invalid={Boolean(settingsErrors.clairicModel)}>
                <FieldLabel htmlFor="settings-clairic-model">
                  {t("settings.clairicModel")}
                </FieldLabel>
                <Input
                  id="settings-clairic-model"
                  value={settings.clairicModel}
                  onChange={(ev) => onSettingsChange("clairicModel", ev.target.value)}
                  list="clairic-models"
                  spellCheck={false}
                  aria-invalid={settingsErrors.clairicModel ? true : undefined}
                />
                {settingsErrors.clairicModel && (
                  <p role="alert" className="m-0 text-[12px] font-medium text-glaze-danger-fg">
                    {settingsErrors.clairicModel}
                  </p>
                )}
              </Field>

              <div className="flex flex-col gap-1.5">
                <NumberField
                  label={t("settings.llmMaxChars")}
                  value={Number.isFinite(settings.maxBodyChars) ? settings.maxBodyChars : null}
                  onValueChange={(v) => onSettingsChange("maxBodyChars", toNumber(v))}
                  unit={t("settings.unitChars")}
                  min={500}
                  max={50000}
                  step={500}
                  className="max-w-[240px]"
                />
                <span className="text-[12px] text-glaze-muted">
                  {t("settings.llmMaxCharsHint")}
                </span>
                {settingsErrors.maxBodyChars && (
                  <p role="alert" className="m-0 text-[12px] font-medium text-glaze-danger-fg">
                    {settingsErrors.maxBodyChars}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <NumberField
                  label={t("settings.clairicMaxChars")}
                  value={
                    Number.isFinite(settings.clairicMaxBodyChars)
                      ? settings.clairicMaxBodyChars
                      : null
                  }
                  onValueChange={(v) => onSettingsChange("clairicMaxBodyChars", toNumber(v))}
                  unit={t("settings.unitChars")}
                  min={500}
                  max={50000}
                  step={500}
                  className="max-w-[240px]"
                />
                <span className="text-[12px] text-glaze-muted">
                  {t("settings.clairicMaxCharsHint")}
                </span>
                {settingsErrors.clairicMaxBodyChars && (
                  <p role="alert" className="m-0 text-[12px] font-medium text-glaze-danger-fg">
                    {settingsErrors.clairicMaxBodyChars}
                  </p>
                )}
              </div>
            </div>

            <datalist id="llm-models">
              <option value="@cf/meta/llama-3.3-70b-instruct-fp8-fast" />
            </datalist>
            <datalist id="clairic-models">
              <option value="@cf/cloudflare/clairic" />
              <option value="@cf/cloudflare/clairic-flash" />
            </datalist>

            <Separator />

            <section className="flex flex-col gap-4" aria-labelledby="h-ai-glance-settings">
              <div className="flex flex-col gap-0.5">
                <h3
                  id="h-ai-glance-settings"
                  className="m-0 font-glaze-display text-[15px] font-extrabold text-glaze-ink"
                >
                  {t("settings.glanceTitle")}
                </h3>
                <p className="m-0 text-[12.5px] text-glaze-muted">
                  {t("settings.glanceSectionDesc")}
                </p>
              </div>

              <Checkbox
                checked={settings.glanceEnabled}
                onCheckedChange={(checked) => onSettingsChange("glanceEnabled", Boolean(checked))}
                label={t("settings.glanceEnabled")}
                description={t("settings.glanceEnabledDesc")}
              />

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <NumberField
                    label={t("settings.glanceWindowHours")}
                    value={
                      Number.isFinite(settings.glanceWindowHours)
                        ? settings.glanceWindowHours
                        : null
                    }
                    onValueChange={(v) => onSettingsChange("glanceWindowHours", toNumber(v))}
                    unit={t("settings.unitHours")}
                    min={1}
                    max={168}
                    step={6}
                    className="max-w-[240px]"
                  />
                  <span className="text-[12px] text-glaze-muted">
                    {t("settings.glanceWindowHoursHint")}
                  </span>
                  {settingsErrors.glanceWindowHours && (
                    <p role="alert" className="m-0 text-[12px] font-medium text-glaze-danger-fg">
                      {settingsErrors.glanceWindowHours}
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-1.5">
                  <NumberField
                    label={t("settings.glanceMaxMessages")}
                    value={
                      Number.isFinite(settings.glanceMaxMessages)
                        ? settings.glanceMaxMessages
                        : null
                    }
                    onValueChange={(v) => onSettingsChange("glanceMaxMessages", toNumber(v))}
                    unit={t("settings.unitMessages")}
                    min={5}
                    max={100}
                    step={5}
                    className="max-w-[240px]"
                  />
                  <span className="text-[12px] text-glaze-muted">
                    {t("settings.glanceMaxMessagesHint")}
                  </span>
                  {settingsErrors.glanceMaxMessages && (
                    <p role="alert" className="m-0 text-[12px] font-medium text-glaze-danger-fg">
                      {settingsErrors.glanceMaxMessages}
                    </p>
                  )}
                </div>
              </div>
            </section>

            <Separator />

            <section className="flex flex-col gap-4" aria-labelledby="h-ai-gateway">
              <div className="flex flex-col gap-0.5">
                <h3
                  id="h-ai-gateway"
                  className="m-0 font-glaze-display text-[15px] font-extrabold text-glaze-ink"
                >
                  {t("settings.gatewayTitle")}
                </h3>
                <p className="m-0 text-[12.5px] text-glaze-muted">
                  {t("settings.gatewaySectionDesc")}
                </p>
              </div>

              <div className="grid grid-cols-1 items-start gap-5 sm:grid-cols-2">
                <Field invalid={Boolean(settingsErrors.aiGatewayId)}>
                  <FieldLabel htmlFor="settings-gateway-id">{t("settings.gatewayId")}</FieldLabel>
                  <FieldDescription>{t("settings.gatewayDesc")}</FieldDescription>
                  <Input
                    id="settings-gateway-id"
                    value={settings.aiGatewayId}
                    placeholder="mail-assistant"
                    spellCheck={false}
                    aria-invalid={settingsErrors.aiGatewayId ? true : undefined}
                    onChange={(ev) => onSettingsChange("aiGatewayId", ev.target.value)}
                  />
                  {settingsErrors.aiGatewayId && (
                    <p role="alert" className="m-0 text-[12px] font-medium text-glaze-danger-fg">
                      {settingsErrors.aiGatewayId}
                    </p>
                  )}
                </Field>

                <div className="pt-1 sm:pt-6">
                  <Checkbox
                    checked={settings.aiGatewayCollectLog}
                    disabled={!settings.aiGatewayId}
                    onCheckedChange={(checked) =>
                      onSettingsChange("aiGatewayCollectLog", Boolean(checked))
                    }
                    label={t("settings.collectLog")}
                    description={t("settings.collectLogDesc")}
                  />
                </div>
              </div>
            </section>
          </div>
        )}

        {tab !== "models" &&
          (rulesQuery.isPending ? (
            <p className="m-0 py-4 text-[13.5px] text-glaze-subtle">{t("rules.loading")}</p>
          ) : rulesQuery.isError ? (
            <AlertBannerCard
              tone="coral"
              title={t("rules.loadFailed")}
              description={rulesQuery.error.message}
              actionLabel={t("common.retry")}
              onAction={() => rulesQuery.refetch()}
            />
          ) : r ? (
            <>
              {tab === "senders" && (
                <div className="flex flex-col gap-4">
                  <p className="m-0 text-[12.5px] text-glaze-muted">{t("rules.sendersDesc")}</p>
                  <SenderRules
                    rules={r.senderRules}
                    hits={rulesQuery.data?.hits ?? {}}
                    errors={re}
                    onChange={(rules) => setRule("senderRules", rules)}
                  />
                </div>
              )}

              {tab === "categories" && (
                <div className="flex flex-col gap-6">
                  <p className="m-0 text-[12.5px] text-glaze-muted">{t("rules.categoriesDesc")}</p>
                  <Field invalid={Boolean(re.guidance)}>
                    <div className="flex items-center justify-between gap-2">
                      <FieldLabel htmlFor="rules-guidance">{t("rules.guidanceLabel")}</FieldLabel>
                      <span className="text-[12px] text-glaze-subtle tabular-nums">
                        {r.guidance.length} / 1000
                      </span>
                    </div>
                    <FieldDescription>{t("rules.guidanceDesc")}</FieldDescription>
                    <Textarea
                      id="rules-guidance"
                      value={r.guidance}
                      maxLength={1000}
                      rows={3}
                      surface="soft"
                      aria-invalid={re.guidance ? true : undefined}
                      placeholder={t("rules.guidancePlaceholder")}
                      onChange={(ev) => setRule("guidance", ev.target.value)}
                    />
                    {re.guidance && (
                      <p role="alert" className="m-0 text-[12px] font-medium text-glaze-danger-fg">
                        {re.guidance}
                      </p>
                    )}
                  </Field>

                  <CategoryTable
                    categories={r.categories}
                    errors={re}
                    tiered={tiered}
                    onChange={(c, patch) =>
                      rulesDraft.update((prev) => ({
                        ...prev,
                        categories: {
                          ...prev.categories,
                          [c]: { ...prev.categories[c], ...patch },
                        },
                      }))
                    }
                  />
                </div>
              )}

              {tab === "thresholds" && (
                <div className="flex flex-col gap-5">
                  <p className="m-0 text-[12.5px] text-glaze-muted">{t("rules.thresholdsDesc")}</p>
                  <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <NumberField
                        label={t("rules.quarantineThreshold")}
                        value={toPercent(r.quarantineMinConfidence)}
                        onValueChange={(v) => setRule("quarantineMinConfidence", fromPercent(v))}
                        unit="%"
                        min={0}
                        max={100}
                        step={5}
                        className="max-w-[220px]"
                      />
                      <span className="text-[12px] text-glaze-muted">
                        {t("rules.quarantineThresholdHint")}
                      </span>
                      {re.quarantineMinConfidence && (
                        <p
                          role="alert"
                          className="m-0 text-[12px] font-medium text-glaze-danger-fg"
                        >
                          {re.quarantineMinConfidence}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <NumberField
                        label={t("rules.escalationThreshold")}
                        value={toPercent(r.escalationConfidence)}
                        onValueChange={(v) => setRule("escalationConfidence", fromPercent(v))}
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
                      {re.escalationConfidence && (
                        <p
                          role="alert"
                          className="m-0 text-[12px] font-medium text-glaze-danger-fg"
                        >
                          {re.escalationConfidence}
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
                        checked={r.forwardVerification}
                        onCheckedChange={(checked) =>
                          setRule("forwardVerification", Boolean(checked))
                        }
                        label={t("rules.forwardOtp")}
                      />
                      <Checkbox
                        checked={r.forwardHighImportance}
                        onCheckedChange={(checked) =>
                          setRule("forwardHighImportance", Boolean(checked))
                        }
                        label={t("rules.forwardHigh")}
                      />
                      <Checkbox
                        checked={r.reviewHighImportance}
                        disabled={!tiered}
                        onCheckedChange={(checked) =>
                          setRule("reviewHighImportance", Boolean(checked))
                        }
                        label={t("rules.reviewHigh")}
                      />
                    </div>
                  </Fieldset>
                </div>
              )}
            </>
          ) : null)}
      </Tile>

      {r && (
        <TestRunDialog
          open={testOpen}
          onClose={() => setTestOpen(false)}
          rules={r}
          invalid={!draftValid}
        />
      )}
    </>
  );
}
