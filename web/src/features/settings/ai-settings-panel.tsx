import { Flask } from "@phosphor-icons/react";
import type { RulesResponse } from "@server/dashboard/contract";
import type { Rules, Settings } from "@server/policy/schema";
import type { UseQueryResult } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertBannerCard } from "@/components/cards/alert-banner-card";
import { Checkbox } from "@/components/controls";
import { InfoTip } from "@/components/info-tip";
import { InputPreview } from "@/components/input-preview";
import { NumberField } from "@/components/number-field";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { FieldLegend, FieldSet } from "@/components/ui/fieldset";
import { Input } from "@/components/ui/input";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { Tile } from "@/components/ui/tile";
import type { FieldErrors, PolicyDraft } from "@/features/policy/use-policy-draft";
import { CategoryTable } from "@/features/rules/category-table";
import { SenderRules } from "@/features/rules/sender-rules";
import { TestRunDialog } from "@/features/rules/test-run-dialog";
import { type AiTab, tabForRulesError } from "./settings-sections";

const toNumber = (v: number | null) => (v !== null && Number.isFinite(v) ? v : Number.NaN);
const toPercent = (r: number) => (Number.isFinite(r) ? Math.round(r * 100) : null);
const fromPercent = (p: number | null) => (p !== null && Number.isFinite(p) ? p / 100 : Number.NaN);

function ModelField({
  id,
  label,
  value,
  defaultValue,
  list,
  error,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  defaultValue: string;
  list: string;
  error: string | undefined;
  onChange: (next: string) => void;
}) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  return (
    <Field invalid={Boolean(error)} className="min-w-0">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-2">
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        {value !== defaultValue && (
          <Button
            variant="ghost"
            size="sm"
            type="button"
            className="px-2 font-semibold text-glaze-active-icon"
            aria-label={t("settings.restoreModelLabel", { label })}
            onClick={() => {
              onChange(defaultValue);
              input.current?.focus();
            }}
          >
            {t("settings.restoreModel")}
          </Button>
        )}
      </div>
      <Input
        ref={input}
        id={id}
        value={value}
        list={list}
        className="font-mono text-[13px]"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        onChange={(ev) => onChange(ev.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      {error ? (
        <p
          id={`${id}-error`}
          role="alert"
          className="m-0 text-xs font-medium text-glaze-danger-fg [overflow-wrap:anywhere]"
        >
          {error}
        </p>
      ) : (
        <InputPreview input={input} value={value} mono />
      )}
    </Field>
  );
}

export interface AiSettingsPanelProps {
  tab: AiTab;
  onTabChange: (tab: AiTab) => void;
  settings: Settings;
  defaults: Settings;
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
  defaults,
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

  useEffect(() => {
    if (tab !== "models" || window.location.hash !== "#h-ai-glance-settings") return;
    const frame = requestAnimationFrame(() => {
      const heading = document.getElementById("h-ai-glance-settings");
      heading?.focus({ preventScroll: true });
      heading?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [tab]);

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
      <Tile
        render={<section />}
        size="f"
        tone="white"
        aria-labelledby="h-ai-settings"
        className="gap-5"
      >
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
            <Button
              variant="secondary"
              size="sm"
              disabled={!r}
              onClick={() => {
                if (
                  rulesDraft.validateDraft((errors) =>
                    onTabChange(tabForRulesError(errors) ?? "senders"),
                  )
                )
                  setTestOpen(true);
              }}
            >
              <Flask aria-hidden="true" size={14} weight="bold" />
              {t("rules.dryRun")}
            </Button>
          </div>
        </header>

        <div className="@container max-w-full pb-0.5">
          <SegmentedControl
            aria-label={t("rules.tabsAria")}
            className="overflow-hidden @max-[600px]:[&_[role=tab]]:min-w-0 @max-[600px]:grid @max-[600px]:w-full @max-[600px]:grid-cols-2 @max-[600px]:[&_[role=tab]]:h-auto @max-[600px]:[&_[role=tab]]:min-h-9 @max-[600px]:[&_[role=tab]]:whitespace-normal @max-[600px]:[&_[role=tab]]:px-1"
            size="sm"
            value={tab}
            options={tabs}
            onValueChange={onTabChange}
          />
        </div>

        {tab === "models" && (
          <div className="@container flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1.5">
                <span className="text-[13px] font-semibold text-glaze-ink">
                  {t("settings.classifierMode")}
                </span>
                <InfoTip>{t("settings.classifierTip")}</InfoTip>
              </div>
              <div className="@container max-w-full pb-0.5">
                <SegmentedControl
                  aria-label={t("settings.classifierMode")}
                  className="overflow-hidden @max-[485px]:grid @max-[485px]:w-full @max-[485px]:grid-cols-1 @max-[485px]:[&_[role=tab]]:h-auto @max-[485px]:[&_[role=tab]]:min-h-9 @max-[485px]:[&_[role=tab]]:min-w-0 @max-[485px]:[&_[role=tab]]:whitespace-normal @max-[485px]:[&_[role=tab]]:px-1"
                  value={settings.classifierMode}
                  options={modeOptions}
                  onValueChange={(v) => onSettingsChange("classifierMode", v)}
                />
              </div>
              <p className="m-0 text-xs text-glaze-muted" aria-live="polite">
                {t(`settings.modeHelp.${settings.classifierMode}`)}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-5 @min-[620px]:grid-cols-2">
              <ModelField
                id="settings-llm-model"
                label={t("settings.llmModel")}
                list="llm-models"
                value={settings.llmModel}
                defaultValue={defaults.llmModel}
                error={settingsErrors.llmModel}
                onChange={(value) => onSettingsChange("llmModel", value)}
              />
              <ModelField
                id="settings-clairic-model"
                label={t("settings.clairicModel")}
                list="clairic-models"
                value={settings.clairicModel}
                defaultValue={defaults.clairicModel}
                error={settingsErrors.clairicModel}
                onChange={(value) => onSettingsChange("clairicModel", value)}
              />
              <div className="flex flex-col gap-1.5">
                <NumberField
                  label={t("settings.llmMaxChars")}
                  inputInvalid={!!settingsErrors.maxBodyChars}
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
                  inputInvalid={!!settingsErrors.clairicMaxBodyChars}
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
              <h3
                id="h-ai-glance-settings"
                tabIndex={-1}
                className="m-0 font-glaze-display text-[15px] font-extrabold text-glaze-ink"
              >
                {t("settings.glanceTitle")}
              </h3>

              <Checkbox
                checked={settings.glanceEnabled}
                onCheckedChange={(checked) => onSettingsChange("glanceEnabled", Boolean(checked))}
                label={t("settings.glanceEnabled")}
                description={t("settings.manualGlance")}
              />

              <div className="grid grid-cols-1 gap-5 @min-[620px]:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <NumberField
                    label={t("settings.glanceWindowHours")}
                    inputInvalid={!!settingsErrors.glanceWindowHours}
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
                    inputInvalid={!!settingsErrors.glanceMaxMessages}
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

              <div className="grid grid-cols-1 items-start gap-5 @min-[620px]:grid-cols-2">
                <Field invalid={Boolean(settingsErrors.aiGatewayId)}>
                  <FieldLabel htmlFor="settings-gateway-id">{t("settings.gatewayId")}</FieldLabel>
                  <FieldDescription>{t("settings.gatewayDesc")}</FieldDescription>
                  <Input
                    id="settings-gateway-id"
                    value={settings.aiGatewayId}
                    maxLength={64}
                    autoCapitalize="none"
                    autoCorrect="off"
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

                <div className="pt-1 @min-[620px]:pt-6">
                  <Checkbox
                    checked={Boolean(settings.aiGatewayId.trim()) && settings.aiGatewayCollectLog}
                    disabled={!settings.aiGatewayId.trim()}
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

                  <FieldSet>
                    <FieldLegend className="flex items-center gap-1.5">
                      <span>{t("rules.overridesTitle")}</span>
                      <InfoTip>{t("rules.overridesTip")}</InfoTip>
                    </FieldLegend>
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
                  </FieldSet>
                </div>
              )}
            </>
          ) : null)}
      </Tile>

      {r && testOpen && (
        <TestRunDialog open={testOpen} onClose={() => setTestOpen(false)} rules={r} />
      )}
    </>
  );
}
