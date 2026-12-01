import { Desktop, Moon, Sun } from "@phosphor-icons/react";
import type { Settings } from "@server/policy/schema";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useSettings } from "@/api/queries";
import { AlertBannerCard } from "@/components/cards/alert-banner-card";
import { InfoTip } from "@/components/info-tip";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Grid } from "@/components/ui/grid";
import { Input } from "@/components/ui/input";
import { NumberField } from "@/components/ui/number-field";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { Separator } from "@/components/ui/separator";
import { Tile } from "@/components/ui/tile";
import { HistoryDialog } from "@/features/policy/history-dialog";
import { PolicyHeader } from "@/features/policy/policy-header";
import { SaveBar } from "@/features/policy/save-bar";
import { usePolicyDraft } from "@/features/policy/use-policy-draft";
import { LOCALE_LABELS, type Locale, resolveLocale, SUPPORTED_LOCALES, setLocale } from "@/i18n";
import { type ThemePreference, useTheme } from "@/lib/theme";
import { TelegramCard } from "./telegram-card";

const toNumber = (v: number | null) => (v !== null && Number.isFinite(v) ? v : Number.NaN);

export function SettingsPage() {
  const { t, i18n } = useTranslation();
  const locale = resolveLocale(i18n.language);
  const query = useSettings();
  const draft = usePolicyDraft("settings", query.data);
  const [historyOpen, setHistoryOpen] = useState(false);
  const theme = useTheme();

  const localeOptions: SegmentedOption<Locale>[] = SUPPORTED_LOCALES.map((loc) => ({
    value: loc,
    label: LOCALE_LABELS[loc],
  }));

  const themeOptions: SegmentedOption<ThemePreference>[] = [
    {
      value: "system",
      label: t("settings.themeSystem"),
      icon: <Desktop size={15} weight="duotone" aria-hidden="true" />,
    },
    {
      value: "light",
      label: t("settings.themeLight"),
      icon: <Sun size={15} weight="duotone" aria-hidden="true" />,
    },
    {
      value: "dark",
      label: t("settings.themeDark"),
      icon: <Moon size={15} weight="duotone" aria-hidden="true" />,
    },
  ];

  const modeOptions: SegmentedOption<Settings["classifierMode"]>[] = [
    { value: "tiered", label: t("settings.modeTiered") },
    { value: "llm", label: t("settings.modeLlm") },
    { value: "clairic", label: t("settings.modeClairic") },
  ];

  const deliveryOptions: SegmentedOption<Settings["immediateDelivery"]>[] = [
    { value: "summary", label: t("settings.deliverySummary") },
    { value: "both", label: t("settings.deliveryBoth") },
    { value: "forward", label: t("settings.deliveryForward") },
  ];

  if (query.isPending) {
    return (
      <Tile size="f" tone="white" className="items-center justify-center py-12">
        <p className="m-0 text-[14px] text-glaze-subtle">{t("settings.loading")}</p>
      </Tile>
    );
  }
  if (query.isError) {
    return (
      <AlertBannerCard
        tone="coral"
        title={t("settings.loadFailed")}
        description={query.error.message}
        actionLabel={t("common.retry")}
        onAction={() => query.refetch()}
      />
    );
  }
  const d = draft.draft;
  if (!d) return null;
  const set = <F extends keyof Settings>(key: F, value: Settings[F]) =>
    draft.update((s) => ({ ...s, [key]: value }));
  const e = draft.errors;
  const ro = query.data.readonly;

  return (
    <div className="flex flex-col gap-4">
      <PolicyHeader
        kind="settings"
        version={query.data.version}
        invalid={query.data.invalid}
        loadedFrom={draft.loadedFrom}
        onHistory={() => setHistoryOpen(true)}
        onDefaults={() => draft.load(query.data.defaults, t("policy.defaultLabel"))}
      />

      <Tile size="f" tone="white" aria-labelledby="h-preferences" className="gap-4">
        <header className="flex flex-col gap-0.5">
          <h2
            id="h-preferences"
            className="m-0 font-glaze-display text-[17.5px] font-extrabold text-glaze-ink"
          >
            {t("settings.preferencesTitle")}
          </h2>
          <p className="m-0 text-[12.5px] text-glaze-muted">{t("settings.preferencesDesc")}</p>
        </header>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-semibold text-glaze-ink">
              {t("settings.languageLabel")}
            </span>
            <div>
              <SegmentedControl
                ariaLabel={t("settings.languageLabel")}
                value={locale}
                options={localeOptions}
                onValueChange={setLocale}
              />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-semibold text-glaze-ink">
              {t("settings.themeLabel")}
            </span>
            <div>
              <SegmentedControl
                ariaLabel={t("settings.themeLabel")}
                value={theme.preference}
                options={themeOptions}
                onValueChange={theme.setPreference}
              />
            </div>
          </div>
        </div>
      </Tile>

      <Grid>
        <Tile size="w" tone="white" aria-labelledby="h-delivery" className="justify-start gap-5">
          <header>
            <h2
              id="h-delivery"
              className="m-0 font-glaze-display text-[17.5px] font-extrabold text-glaze-ink"
            >
              {t("settings.deliveryTitle")}
            </h2>
          </header>

          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1.5">
                <span className="text-[13px] font-semibold text-glaze-ink">
                  {t("settings.deliveryMode")}
                </span>
                <InfoTip>{t("settings.deliveryTip")}</InfoTip>
              </div>
              <div>
                <SegmentedControl
                  ariaLabel={t("settings.deliveryMode")}
                  size="sm"
                  value={d.immediateDelivery}
                  options={deliveryOptions}
                  onValueChange={(v) => set("immediateDelivery", v)}
                />
              </div>
            </div>

            <Field invalid={Boolean(e.senderName)}>
              <FieldLabel htmlFor="settings-sender-name">{t("settings.senderName")}</FieldLabel>
              <FieldDescription>{`${d.senderName || "…"} <${ro.senderAddress}>`}</FieldDescription>
              <Input
                id="settings-sender-name"
                value={d.senderName}
                maxLength={40}
                aria-invalid={e.senderName ? true : undefined}
                onChange={(ev) => set("senderName", ev.target.value)}
              />
              {e.senderName && (
                <p role="alert" className="m-0 text-[12px] font-medium text-glaze-danger-fg">
                  {e.senderName}
                </p>
              )}
            </Field>
          </div>
        </Tile>

        <TelegramCard settings={d} onChange={(key, value) => set(key, value)} />
      </Grid>

      <Tile size="f" tone="white" aria-labelledby="h-ai-engine" className="gap-5">
        <header>
          <h2
            id="h-ai-engine"
            className="m-0 font-glaze-display text-[17.5px] font-extrabold text-glaze-ink"
          >
            {t("settings.aiTitle")}
          </h2>
        </header>

        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-[13px] font-semibold text-glaze-ink">
                {t("settings.classifierMode")}
              </span>
              <InfoTip>{t("settings.classifierTip")}</InfoTip>
            </div>
            <div>
              <SegmentedControl
                ariaLabel={t("settings.classifierMode")}
                value={d.classifierMode}
                options={modeOptions}
                onValueChange={(v) => set("classifierMode", v)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <Field invalid={Boolean(e.llmModel)}>
              <FieldLabel htmlFor="settings-llm-model">{t("settings.llmModel")}</FieldLabel>
              <Input
                id="settings-llm-model"
                value={d.llmModel}
                onChange={(ev) => set("llmModel", ev.target.value)}
                list="llm-models"
                spellCheck={false}
                aria-invalid={e.llmModel ? true : undefined}
              />
              {e.llmModel && (
                <p role="alert" className="m-0 text-[12px] font-medium text-glaze-danger-fg">
                  {e.llmModel}
                </p>
              )}
            </Field>

            <Field invalid={Boolean(e.clairicModel)}>
              <FieldLabel htmlFor="settings-clairic-model">{t("settings.clairicModel")}</FieldLabel>
              <Input
                id="settings-clairic-model"
                value={d.clairicModel}
                onChange={(ev) => set("clairicModel", ev.target.value)}
                list="clairic-models"
                spellCheck={false}
                aria-invalid={e.clairicModel ? true : undefined}
              />
              {e.clairicModel && (
                <p role="alert" className="m-0 text-[12px] font-medium text-glaze-danger-fg">
                  {e.clairicModel}
                </p>
              )}
            </Field>

            <div className="flex flex-col gap-1.5">
              <NumberField
                label={t("settings.llmMaxChars")}
                value={Number.isFinite(d.maxBodyChars) ? d.maxBodyChars : null}
                onValueChange={(v) => set("maxBodyChars", toNumber(v))}
                unit={t("settings.unitChars")}
                min={500}
                max={50000}
                step={500}
                className="max-w-[240px]"
              />
              <span className="text-[12px] text-glaze-muted">{t("settings.llmMaxCharsHint")}</span>
              {e.maxBodyChars && (
                <p role="alert" className="m-0 text-[12px] font-medium text-glaze-danger-fg">
                  {e.maxBodyChars}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <NumberField
                label={t("settings.clairicMaxChars")}
                value={Number.isFinite(d.clairicMaxBodyChars) ? d.clairicMaxBodyChars : null}
                onValueChange={(v) => set("clairicMaxBodyChars", toNumber(v))}
                unit={t("settings.unitChars")}
                min={500}
                max={50000}
                step={500}
                className="max-w-[240px]"
              />
              <span className="text-[12px] text-glaze-muted">
                {t("settings.clairicMaxCharsHint")}
              </span>
              {e.clairicMaxBodyChars && (
                <p role="alert" className="m-0 text-[12px] font-medium text-glaze-danger-fg">
                  {e.clairicMaxBodyChars}
                </p>
              )}
            </div>
          </div>

          <Separator />

          <div className="grid grid-cols-1 items-start gap-5 sm:grid-cols-2">
            <Field invalid={Boolean(e.aiGatewayId)}>
              <FieldLabel htmlFor="settings-gateway-id">{t("settings.gatewayId")}</FieldLabel>
              <FieldDescription>{t("settings.gatewayDesc")}</FieldDescription>
              <Input
                id="settings-gateway-id"
                value={d.aiGatewayId}
                placeholder="mail-assistant"
                spellCheck={false}
                aria-invalid={e.aiGatewayId ? true : undefined}
                onChange={(ev) => set("aiGatewayId", ev.target.value)}
              />
              {e.aiGatewayId && (
                <p role="alert" className="m-0 text-[12px] font-medium text-glaze-danger-fg">
                  {e.aiGatewayId}
                </p>
              )}
            </Field>

            <div className="pt-1 sm:pt-6">
              <Checkbox
                checked={d.aiGatewayCollectLog}
                disabled={!d.aiGatewayId}
                onCheckedChange={(checked) => set("aiGatewayCollectLog", Boolean(checked))}
                label={t("settings.collectLog")}
                description={t("settings.collectLogDesc")}
              />
            </div>
          </div>

          <datalist id="llm-models">
            <option value="@cf/meta/llama-3.3-70b-instruct-fp8-fast" />
          </datalist>
          <datalist id="clairic-models">
            <option value="@cf/cloudflare/clairic" />
            <option value="@cf/cloudflare/clairic-flash" />
          </datalist>
        </div>
      </Tile>

      <Tile size="f" tone="white" aria-labelledby="h-system" className="gap-5">
        <header>
          <h2
            id="h-system"
            className="m-0 font-glaze-display text-[17.5px] font-extrabold text-glaze-ink"
          >
            {t("settings.systemTitle")}
          </h2>
        </header>

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
          <div className="flex flex-col gap-1.5">
            <NumberField
              label={t("settings.retentionLabel")}
              value={Number.isFinite(d.retentionDays) ? d.retentionDays : null}
              onValueChange={(v) => set("retentionDays", toNumber(v))}
              unit={t("settings.unitDays")}
              min={1}
              max={3650}
            />
            <span className="text-[12px] text-glaze-muted">{t("settings.retentionHint")}</span>
            {e.retentionDays && (
              <p role="alert" className="m-0 text-[12px] font-medium text-glaze-danger-fg">
                {e.retentionDays}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-[12px] font-bold tracking-wide text-glaze-subtle uppercase">
              {t("settings.readonlyTitle")}
            </span>
            <dl className="m-0 grid grid-cols-1 gap-x-4 gap-y-2 rounded-inner bg-glaze-soft p-4 text-[12.5px] sm:grid-cols-[136px_minmax(0,1fr)]">
              <dt className="font-semibold text-glaze-muted">{t("settings.roDestination")}</dt>
              <dd className="m-0 font-mono text-glaze-ink [overflow-wrap:anywhere]">
                {ro.destination}
              </dd>
              <dt className="font-semibold text-glaze-muted">{t("settings.roSender")}</dt>
              <dd className="m-0 font-mono text-glaze-ink [overflow-wrap:anywhere]">
                {ro.senderAddress}
              </dd>
              <dt className="font-semibold text-glaze-muted">{t("settings.roTimezone")}</dt>
              <dd className="m-0 text-glaze-ink">{ro.timezone}</dd>
              <dt className="font-semibold text-glaze-muted">{t("settings.roAuthserv")}</dt>
              <dd className="m-0 font-mono text-glaze-ink">{ro.trustedAuthservSuffix}</dd>
              <dt className="font-semibold text-glaze-muted">{t("settings.roAccess")}</dt>
              <dd className="m-0 text-glaze-ink [overflow-wrap:anywhere]">
                {ro.accessTeamDomain || t("settings.notConfigured")}
              </dd>
            </dl>
          </div>
        </div>
      </Tile>

      <SaveBar
        dirty={draft.dirty}
        saving={draft.saving}
        feedback={draft.feedback}
        onSave={draft.submit}
        onDiscard={draft.reset}
        onReloadLatest={() => {
          draft.clearFeedback();
          query.refetch();
        }}
      />
      <HistoryDialog
        kind="settings"
        open={historyOpen}
        currentVersion={query.data.version?.version ?? null}
        onClose={() => setHistoryOpen(false)}
        onLoad={draft.load}
      />
    </div>
  );
}
