import {
  ArrowCounterClockwise,
  Cloud,
  Database,
  Desktop,
  EnvelopeSimple,
  Key,
  Moon,
  Palette,
  type Icon as PhosphorIcon,
  Sparkle,
  Sun,
  TelegramLogo,
  Warning,
} from "@phosphor-icons/react";
import type { Settings } from "@server/policy/schema";
import { cn } from "cn";
import { type KeyboardEvent, type ReactNode, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useSettings } from "@/api";
import { AlertBannerCard } from "@/components/cards/alert-banner-card";
import { InfoTip } from "@/components/info-tip";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { HueTag } from "@/components/ui/hue-tag";
import { Input } from "@/components/ui/input";
import { NumberField } from "@/components/ui/number-field";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { Tile } from "@/components/ui/tile";
import { SaveBar } from "@/features/policy/save-bar";
import { usePolicyDraft } from "@/features/policy/use-policy-draft";
import { LOCALE_LABELS, type Locale, resolveLocale, SUPPORTED_LOCALES, setLocale } from "@/i18n";
import { useDateFormat } from "@/lib/format";
import { type ThemePreference, useTheme } from "@/lib/theme";
import { replaceSearch, useSearch } from "@/lib/url-state";
import { ApiTokensCard } from "./api-tokens-card";
import {
  applySectionDefaults,
  DEFAULT_SETTINGS_SECTION,
  isPolicySection,
  parseSettingsSection,
  SETTINGS_SECTIONS,
  type SettingsSection,
  sectionForError,
  sectionHasError,
  sectionIsDirty,
  sectionMatchesDefaults,
} from "./settings-sections";
import { TelegramCard } from "./telegram-card";

const toNumber = (v: number | null) => (v !== null && Number.isFinite(v) ? v : Number.NaN);

const SECTION_ICONS: Record<SettingsSection, PhosphorIcon> = {
  delivery: EnvelopeSimple,
  ai: Sparkle,
  gateway: Cloud,
  telegram: TelegramLogo,
  tokens: Key,
  system: Database,
  preferences: Palette,
};

function SectionHeader({
  headingId,
  title,
  description,
  trailing,
}: {
  headingId: string;
  title: string;
  description?: string;
  trailing?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <h2
          id={headingId}
          className="m-0 font-glaze-display text-[17.5px] font-extrabold text-glaze-ink"
        >
          {title}
        </h2>
        {description && <p className="m-0 text-[12.5px] text-glaze-muted">{description}</p>}
      </div>
      {trailing}
    </header>
  );
}

export function SettingsPage() {
  const { t, i18n } = useTranslation();
  const locale = resolveLocale(i18n.language);
  const fmt = useDateFormat();
  const query = useSettings();
  const draft = usePolicyDraft("settings", query.data);
  const theme = useTheme();
  const search = useSearch();
  const section = parseSettingsSection(search);
  const tabRefs = useRef<Partial<Record<SettingsSection, HTMLButtonElement | null>>>({});

  function selectSection(next: SettingsSection) {
    replaceSearch((params) => {
      if (next === DEFAULT_SETTINGS_SECTION) params.delete("section");
      else params.set("section", next);
    });
  }

  function onTabKeyDown(e: KeyboardEvent<HTMLButtonElement>, idx: number) {
    let targetIdx: number | null = null;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      targetIdx = (idx + 1) % SETTINGS_SECTIONS.length;
    } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      targetIdx = (idx - 1 + SETTINGS_SECTIONS.length) % SETTINGS_SECTIONS.length;
    } else if (e.key === "Home") {
      targetIdx = 0;
    } else if (e.key === "End") {
      targetIdx = SETTINGS_SECTIONS.length - 1;
    }
    if (targetIdx === null) return;
    e.preventDefault();
    const next = SETTINGS_SECTIONS[targetIdx];
    if (!next) return;
    selectSection(next);
    tabRefs.current[next]?.focus();
  }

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
  const meta = query.data.meta;

  const atSectionDefaults = sectionMatchesDefaults(section, d, query.data.defaults);
  const headerMeta = isPolicySection(section) ? (
    <div className="flex flex-wrap items-center gap-2">
      <HueTag hue={meta ? "periwinkle" : "sky"} size="sm">
        {meta ? t("policy.customConfig") : t("policy.defaultConfig")}
      </HueTag>
      {meta && <span className="text-[12px] text-glaze-muted">{fmt.short(meta.updatedAt)}</span>}
      <Button
        variant="ghost"
        size="sm"
        disabled={atSectionDefaults}
        onClick={() =>
          draft.update((cur) => applySectionDefaults(section, cur, query.data.defaults))
        }
      >
        <ArrowCounterClockwise aria-hidden="true" size={14} weight="bold" />
        {t("settings.restoreSectionDefaults")}
      </Button>
    </div>
  ) : undefined;

  return (
    <div className="flex flex-col gap-4">
      {query.data.invalid && (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-inner bg-glaze-warn-bg px-4 py-3 text-[13px] font-medium text-glaze-warn-fg"
        >
          <Warning aria-hidden="true" size={17} weight="fill" className="shrink-0" />
          <span>{t("policy.invalidBanner")}</span>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[232px_minmax(0,1fr)]">
        <nav className="rounded-tile bg-glaze-card p-2 lg:sticky lg:top-4">
          <div
            role="tablist"
            aria-label={t("settings.navAria")}
            className="flex flex-row gap-1 overflow-x-auto lg:flex-col lg:overflow-visible"
          >
            {SETTINGS_SECTIONS.map((id, idx) => {
              const Icon = SECTION_ICONS[id];
              const active = section === id;
              const hasErr = sectionHasError(id, e);
              const isDirty = sectionIsDirty(id, d, query.data.data);

              return (
                <button
                  key={id}
                  ref={(el) => {
                    tabRefs.current[id] = el;
                  }}
                  id={`settings-tab-${id}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls="settings-panel"
                  tabIndex={active ? 0 : -1}
                  onClick={() => selectSection(id)}
                  onKeyDown={(ev) => onTabKeyDown(ev, idx)}
                  className={cn(
                    "flex h-10 shrink-0 cursor-pointer items-center gap-2.5 rounded-item px-3 text-[13.5px] font-semibold whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-glaze-accent lg:w-full",
                    active
                      ? "bg-glaze-active-bg text-glaze-active-fg"
                      : "text-glaze-label hover:bg-glaze-soft hover:text-glaze-ink",
                  )}
                >
                  <Icon
                    size={16}
                    weight={active ? "fill" : "duotone"}
                    aria-hidden="true"
                    className={cn(
                      "shrink-0",
                      active ? "text-glaze-active-icon" : "text-glaze-subtle",
                    )}
                  />
                  <span>{t(`settings.nav.${id}`)}</span>
                  {hasErr ? (
                    <>
                      <span
                        className="ml-auto h-2 w-2 shrink-0 rounded-full bg-glaze-danger-fg"
                        title={t("settings.errorDotLabel")}
                        aria-hidden="true"
                      />
                      <span className="sr-only">{t("settings.errorDotLabel")}</span>
                    </>
                  ) : isDirty ? (
                    <>
                      <span
                        className="ml-auto h-2 w-2 shrink-0 rounded-full bg-glaze-accent"
                        title={t("settings.unsavedDotLabel")}
                        aria-hidden="true"
                      />
                      <span className="sr-only">{t("settings.unsavedDotLabel")}</span>
                    </>
                  ) : null}
                </button>
              );
            })}
          </div>
        </nav>

        <div className="flex min-w-0 flex-col gap-4">
          <div role="tabpanel" id="settings-panel" aria-labelledby={`settings-tab-${section}`}>
            {section === "delivery" && (
              <Tile size="f" tone="white" aria-labelledby="h-delivery" className="gap-5">
                <SectionHeader
                  headingId="h-delivery"
                  title={t("settings.deliveryTitle")}
                  description={t("settings.deliveryDesc")}
                  trailing={headerMeta}
                />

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

                  <Field invalid={Boolean(e.senderName)} className="max-w-md">
                    <FieldLabel htmlFor="settings-sender-name">
                      {t("settings.senderName")}
                    </FieldLabel>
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
            )}

            {section === "ai" && (
              <Tile size="f" tone="white" aria-labelledby="h-ai-engine" className="gap-5">
                <SectionHeader
                  headingId="h-ai-engine"
                  title={t("settings.nav.ai")}
                  description={t("settings.aiDesc")}
                  trailing={headerMeta}
                />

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
                        <p
                          role="alert"
                          className="m-0 text-[12px] font-medium text-glaze-danger-fg"
                        >
                          {e.llmModel}
                        </p>
                      )}
                    </Field>

                    <Field invalid={Boolean(e.clairicModel)}>
                      <FieldLabel htmlFor="settings-clairic-model">
                        {t("settings.clairicModel")}
                      </FieldLabel>
                      <Input
                        id="settings-clairic-model"
                        value={d.clairicModel}
                        onChange={(ev) => set("clairicModel", ev.target.value)}
                        list="clairic-models"
                        spellCheck={false}
                        aria-invalid={e.clairicModel ? true : undefined}
                      />
                      {e.clairicModel && (
                        <p
                          role="alert"
                          className="m-0 text-[12px] font-medium text-glaze-danger-fg"
                        >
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
                      <span className="text-[12px] text-glaze-muted">
                        {t("settings.llmMaxCharsHint")}
                      </span>
                      {e.maxBodyChars && (
                        <p
                          role="alert"
                          className="m-0 text-[12px] font-medium text-glaze-danger-fg"
                        >
                          {e.maxBodyChars}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <NumberField
                        label={t("settings.clairicMaxChars")}
                        value={
                          Number.isFinite(d.clairicMaxBodyChars) ? d.clairicMaxBodyChars : null
                        }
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
                        <p
                          role="alert"
                          className="m-0 text-[12px] font-medium text-glaze-danger-fg"
                        >
                          {e.clairicMaxBodyChars}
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
                </div>
              </Tile>
            )}

            {section === "gateway" && (
              <Tile size="f" tone="white" aria-labelledby="h-gateway" className="gap-5">
                <SectionHeader
                  headingId="h-gateway"
                  title={t("settings.gatewayTitle")}
                  description={t("settings.gatewaySectionDesc")}
                  trailing={headerMeta}
                />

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
              </Tile>
            )}

            {section === "telegram" && (
              <TelegramCard
                settings={d}
                onChange={(key, value) => set(key, value)}
                headerMeta={headerMeta}
              />
            )}

            {section === "tokens" && <ApiTokensCard />}

            {section === "system" && (
              <Tile size="f" tone="white" aria-labelledby="h-system" className="gap-5">
                <SectionHeader
                  headingId="h-system"
                  title={t("settings.systemTitle")}
                  description={t("settings.systemDesc")}
                  trailing={headerMeta}
                />

                <div className="flex flex-col gap-6">
                  <div className="flex max-w-xs flex-col gap-1.5">
                    <NumberField
                      label={t("settings.retentionLabel")}
                      value={Number.isFinite(d.retentionDays) ? d.retentionDays : null}
                      onValueChange={(v) => set("retentionDays", toNumber(v))}
                      unit={t("settings.unitDays")}
                      min={1}
                      max={3650}
                    />
                    <span className="text-[12px] text-glaze-muted">
                      {t("settings.retentionHint")}
                    </span>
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
                    <dl className="m-0 grid grid-cols-1 gap-x-4 gap-y-2 rounded-inner bg-glaze-soft p-4 text-[12.5px] sm:grid-cols-[148px_minmax(0,1fr)]">
                      <dt className="font-semibold text-glaze-muted">
                        {t("settings.roDestination")}
                      </dt>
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
            )}

            {section === "preferences" && (
              <Tile size="f" tone="white" aria-labelledby="h-preferences" className="gap-5">
                <SectionHeader
                  headingId="h-preferences"
                  title={t("settings.preferencesTitle")}
                  description={t("settings.preferencesDesc")}
                />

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
            )}
          </div>

          <SaveBar
            dirty={draft.dirty}
            saving={draft.saving}
            feedback={draft.feedback}
            onSave={() =>
              draft.submit((errs) => {
                const target = sectionForError(errs);
                if (target) selectSection(target);
              })
            }
            onDiscard={draft.reset}
            onReloadLatest={draft.reloadLatest}
          />
        </div>
      </div>
    </div>
  );
}
