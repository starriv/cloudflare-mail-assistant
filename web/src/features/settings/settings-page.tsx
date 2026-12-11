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
import type { PolicyMeta } from "@server/dashboard/contract";
import type { Settings } from "@server/policy/schema";
import { cn } from "cn";
import { type KeyboardEvent, type ReactNode, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useRules, useSettings } from "@/api";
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
import { replaceSearch, setNavigationGuard, useSearch } from "@/lib/url-state";
import { AiSettingsPanel } from "./ai-settings-panel";
import { ApiTokensCard } from "./api-tokens-card";
import {
  type AiTab,
  applyRulesTabDefaults,
  applySectionDefaults,
  DEFAULT_AI_TAB,
  DEFAULT_SETTINGS_SECTION,
  isPolicySection,
  parseAiTab,
  parseSettingsSection,
  rulesTabMatchesDefaults,
  SETTINGS_SECTIONS,
  type SettingsSection,
  sectionForError,
  sectionHasError,
  sectionIsDirty,
  sectionMatchesDefaults,
  tabForRulesError,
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

function PolicySectionMeta({
  meta,
  atDefaults,
  onResetDefaults,
}: {
  meta: PolicyMeta | null;
  atDefaults: boolean;
  onResetDefaults: () => void;
}) {
  const { t } = useTranslation();
  const fmt = useDateFormat();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <HueTag hue={meta ? "periwinkle" : "sky"} size="sm">
        {meta ? t("policy.customConfig") : t("policy.defaultConfig")}
      </HueTag>
      {meta && <span className="text-[12px] text-glaze-muted">{fmt.short(meta.updatedAt)}</span>}
      <Button variant="ghost" size="sm" disabled={atDefaults} onClick={onResetDefaults}>
        <ArrowCounterClockwise aria-hidden="true" size={14} weight="bold" />
        {t("settings.restoreSectionDefaults")}
      </Button>
    </div>
  );
}

export function SettingsPage() {
  const { t, i18n } = useTranslation();
  const locale = resolveLocale(i18n.language);
  const query = useSettings();
  const rulesQuery = useRules();
  const draft = usePolicyDraft("settings", query.data, { manageGuard: false });
  const rulesDraft = usePolicyDraft("rules", rulesQuery.data, { manageGuard: false });
  const theme = useTheme();
  const search = useSearch();
  const section = parseSettingsSection(search);
  const aiTab = parseAiTab(search);
  const tabRefs = useRef<Partial<Record<SettingsSection, HTMLButtonElement | null>>>({});

  const anyDirty = draft.dirty || rulesDraft.dirty;
  useEffect(() => {
    setNavigationGuard(anyDirty ? () => true : null);
    if (!anyDirty) return () => setNavigationGuard(null);
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      setNavigationGuard(null);
    };
  }, [anyDirty]);

  function selectSection(next: SettingsSection) {
    replaceSearch((params) => {
      if (next === DEFAULT_SETTINGS_SECTION) params.delete("section");
      else params.set("section", next);
      if (next !== "ai") params.delete("tab");
    });
    if (typeof document !== "undefined") {
      document.querySelector<HTMLElement>("[data-app-scroll]")?.scrollTo({ top: 0 });
    }
  }

  function selectAiTab(next: AiTab) {
    replaceSearch((params) => {
      params.set("section", "ai");
      if (next === DEFAULT_AI_TAB) params.delete("tab");
      else params.set("tab", next);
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

  const isRulesSubTab = section === "ai" && aiTab !== "models";
  const headerMeta = isRulesSubTab ? (
    rulesQuery.data && rulesDraft.draft ? (
      <PolicySectionMeta
        meta={rulesQuery.data.meta}
        atDefaults={rulesTabMatchesDefaults(aiTab, rulesDraft.draft, rulesQuery.data.defaults)}
        onResetDefaults={() => {
          const defaults = rulesQuery.data.defaults;
          rulesDraft.update((cur) => applyRulesTabDefaults(aiTab, cur, defaults));
        }}
      />
    ) : undefined
  ) : isPolicySection(section) ? (
    <PolicySectionMeta
      meta={query.data.meta}
      atDefaults={sectionMatchesDefaults(section, d, query.data.defaults)}
      onResetDefaults={() =>
        draft.update((cur) => applySectionDefaults(section, cur, query.data.defaults))
      }
    />
  ) : undefined;

  const combinedFeedback =
    section === "ai" && aiTab !== "models"
      ? (rulesDraft.feedback ?? draft.feedback)
      : (draft.feedback ?? rulesDraft.feedback);

  async function handleSaveAll(): Promise<boolean> {
    if (!draft.dirty && draft.feedback) draft.clearFeedback();
    if (!rulesDraft.dirty && rulesDraft.feedback) rulesDraft.clearFeedback();

    if (
      draft.dirty &&
      !draft.validateDraft((errs) => {
        const target = sectionForError(errs);
        if (target === "ai") selectAiTab("models");
        else if (target) selectSection(target);
      })
    ) {
      return false;
    }

    if (
      rulesDraft.dirty &&
      !rulesDraft.validateDraft((errs) => {
        selectAiTab(tabForRulesError(errs) ?? "senders");
      })
    ) {
      return false;
    }

    let settingsSaved = false;
    if (draft.dirty) {
      const ok = await draft.submit(
        (errs) => {
          const target = sectionForError(errs);
          if (target === "ai") selectAiTab("models");
          else if (target) selectSection(target);
        },
        { silentSuccessToast: rulesDraft.dirty },
      );
      if (!ok) return false;
      settingsSaved = true;
    }
    if (rulesDraft.dirty) {
      const ok = await rulesDraft.submit(
        (errs) => {
          selectAiTab(tabForRulesError(errs) ?? "senders");
        },
        { silentSuccessToast: settingsSaved },
      );
      if (!ok) return false;
    }
    return true;
  }

  return (
    <div className="flex flex-col gap-4">
      {(query.data.invalid || rulesQuery.data?.invalid) && (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-inner bg-glaze-warn-bg px-4 py-3 text-[13px] font-medium text-glaze-warn-fg"
        >
          <Warning aria-hidden="true" size={17} weight="fill" className="shrink-0" />
          <span>{t("policy.invalidBanner")}</span>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[232px_minmax(0,1fr)]">
        <nav className="rounded-tile bg-glaze-card p-2 lg:sticky lg:top-0">
          <div
            role="tablist"
            aria-label={t("settings.navAria")}
            className="flex flex-row gap-1 overflow-x-auto lg:flex-col lg:overflow-visible"
          >
            {SETTINGS_SECTIONS.map((id, idx) => {
              const Icon = SECTION_ICONS[id];
              const active = section === id;
              const hasErr =
                id === "ai"
                  ? sectionHasError("ai", e) || Object.keys(rulesDraft.errors).length > 0
                  : sectionHasError(id, e);
              const isDirty =
                id === "ai"
                  ? sectionIsDirty("ai", d, query.data.data) || rulesDraft.dirty
                  : sectionIsDirty(id, d, query.data.data);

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
                    <div className="max-w-full overflow-x-auto pb-0.5">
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
              <AiSettingsPanel
                tab={aiTab}
                onTabChange={selectAiTab}
                settings={d}
                settingsErrors={e}
                onSettingsChange={set}
                rulesQuery={rulesQuery}
                rulesDraft={rulesDraft}
                headerMeta={headerMeta}
              />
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
            dirty={anyDirty}
            saving={draft.saving || rulesDraft.saving}
            feedback={combinedFeedback}
            onSave={handleSaveAll}
            onDiscard={() => {
              draft.reset();
              rulesDraft.reset();
            }}
            onReloadLatest={() => {
              if (draft.feedback?.kind === "conflict") draft.reloadLatest();
              if (rulesDraft.feedback?.kind === "conflict") rulesDraft.reloadLatest();
            }}
          />
        </div>
      </div>
    </div>
  );
}
