import {
  ArrowUpRight,
  CheckCircle,
  LockSimple,
  ShieldCheck,
  WarningCircle,
} from "@phosphor-icons/react";
import {
  isLoopback,
  type OutboundProvider,
  type OutboundStatus,
  OutboundUpdate,
  ResendResult,
  WebhookSecret,
} from "@server/outbound/schema";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { isConflictError } from "@/api";
import { isApiError } from "@/api/core/errors";
import { http } from "@/api/core/http";
import { AlertBannerCard } from "@/components/cards/alert-banner-card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { HueTag } from "@/components/ui/hue-tag";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { SaveFeedback } from "@/features/policy/use-policy-draft";
import { replaceSearch } from "@/lib/url-state";

function connectionNotice() {
  const params = new URLSearchParams(window.location.search);
  const result = ResendResult.safeParse(params.get("resend"));
  if (!result.success || params.get("section") !== "outbound") return null;
  return { result: result.data, revokeFailed: params.get("revoke") === "failed" };
}

const queryKey = ["outbound"] as const;
const providers = [
  { value: "cloudflare", label: "Cloudflare" },
  { value: "resend", label: "Resend" },
] as const;

export function useOutboundDraft(active: boolean) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [draft, setDraft] = useState<OutboundUpdate | null>(null);
  const [saving, setSaving] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [redirectTo, setRedirectTo] = useState("");
  const [notice, setNotice] = useState(connectionNotice);
  useEffect(() => {
    if (redirectTo) window.location.assign(redirectTo);
  }, [redirectTo]);
  useEffect(() => {
    if (!connectionNotice()) return;
    replaceSearch((params) => {
      params.delete("resend");
      params.delete("revoke");
    });
  }, []);
  useEffect(() => {
    function restore(event: PageTransitionEvent) {
      if (event.persisted) {
        setRedirectTo("");
        setConnecting(false);
        void client.invalidateQueries({ queryKey });
      }
    }
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, [client]);
  const [feedback, setFeedback] = useState<SaveFeedback | null>(null);
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => http.get<OutboundStatus>("/outbound", { signal }),
    enabled: active && !draft,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const status = query.data;
  const provider = draft?.provider ?? status?.provider;
  const hasKey = status?.keySource === "worker" || status?.keySource === "dashboard";
  // Only the provider selection can be pending when starting OAuth. Leave other navigation guards intact.
  const dirty =
    !redirectTo &&
    !!draft &&
    (provider !== "resend" ||
      hasKey ||
      !!draft.apiKey ||
      !!draft.webhookSecret ||
      !!draft.clearWebhook);
  const error =
    draft?.webhookSecret && !WebhookSecret.safeParse(draft.webhookSecret).success
      ? t("settings.outbound.invalidWebhook")
      : provider === "resend" && !hasKey && !status?.canStoreKey
        ? t("settings.outbound.locked")
        : provider === "resend" && !hasKey && !draft?.apiKey?.trim()
          ? t("settings.outbound.required")
          : draft && !OutboundUpdate.safeParse(draft).success
            ? t("settings.outbound.invalid")
            : null;

  async function connect() {
    if (!status || connecting) return;
    setNotice(null);
    setConnecting(true);
    try {
      const { url } = await http.post<{ url: string }>("/outbound/resend/start", {
        baseVersion: draft?.baseVersion ?? status.version,
      });
      setRedirectTo(url);
    } catch (err) {
      const conflict = isConflictError(err);
      const migration = isApiError(err) && err.message === "migration";
      setNotice({
        result: conflict ? "conflict" : migration ? "migration" : "failed",
        revokeFailed: false,
      });
      setConnecting(false);
      if (conflict) {
        setDraft(null);
        void query.refetch();
      }
    }
  }

  function edit(
    provider: OutboundProvider,
    changes: Omit<OutboundUpdate, "baseVersion" | "provider"> = {},
  ) {
    if (!status) return;
    setFeedback(null);
    setNotice(null);
    const next = { ...(draft?.provider === provider ? draft : {}), ...changes };
    setDraft(
      provider === status.provider &&
        !next.apiKey &&
        !next.clearKey &&
        !next.webhookSecret &&
        !next.clearWebhook
        ? null
        : {
            provider,
            ...next,
            baseVersion: draft?.baseVersion ?? status.version,
          },
    );
  }

  function reset() {
    setDraft(null);
    setFeedback(null);
  }

  function validate() {
    if (!dirty || !error) return true;
    setFeedback({ kind: "invalid", message: error });
    return false;
  }

  async function submit() {
    if (!draft || !validate()) return false;
    setSaving(true);
    try {
      // 仅缓存脱敏后的状态，不在 mutation 缓存中保留请求体。
      const result = await http.put<OutboundStatus>("/outbound", draft);
      client.setQueryData(queryKey, result);
      reset();
      return true;
    } catch (err) {
      setFeedback(
        isConflictError(err)
          ? { kind: "conflict", message: t("policy.conflictError") }
          : {
              kind: "error",
              message: t("policy.saveFailed", {
                message: err instanceof Error ? err.message : String(err),
              }),
            },
      );
      return false;
    } finally {
      setSaving(false);
    }
  }

  return {
    query,
    provider,
    apiKey: draft?.apiKey ?? "",
    clearKey: draft?.clearKey ?? false,
    webhookSecret: draft?.webhookSecret ?? "",
    clearWebhook: draft?.clearWebhook ?? false,
    hasKey,
    dirty,
    saving: saving || connecting,
    connecting,
    connect,
    notice,
    feedback,
    edit,
    reset,
    validate,
    submit,
    reloadLatest() {
      reset();
      void query.refetch();
    },
  };
}

export function OutboundFields({
  form,
  sender,
  otherChanges,
}: {
  form: ReturnType<typeof useOutboundDraft>;
  sender: string;
  otherChanges: boolean;
}) {
  const { t } = useTranslation();
  const { query, provider, hasKey, edit } = form;
  if (query.isPending)
    return <p className="m-0 text-sm text-glaze-muted">{t("settings.loading")}</p>;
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
  const { keySource, webhookSource, canStoreKey } = query.data;
  const storedWebhook = webhookSource === "dashboard" || webhookSource === "unreadable";
  const storedKey = keySource === "dashboard" || keySource === "unreadable" || storedWebhook;
  const local = isLoopback(window.location.hostname);
  const publicOrigin =
    !local && window.location.protocol === "https:" ? window.location.origin : "";
  const blocked = otherChanges || !!form.apiKey || !!form.webhookSecret || form.clearWebhook;
  const notice = form.notice;
  const success = notice?.result === "connected" || notice?.result === "local";
  const hasWebhook = webhookSource === "dashboard" || webhookSource === "worker";
  const invalid = form.feedback?.kind === "invalid";
  return (
    <>
      <div className="flex flex-col gap-2">
        <SegmentedControl<OutboundProvider | "">
          aria-label={t("settings.nav.outbound")}
          className="grid w-full grid-cols-2 overflow-hidden [&_button]:min-h-9 [&_button]:px-1"
          size="sm"
          value={provider ?? ""}
          options={[...providers]}
          onValueChange={(value) => value && edit(value)}
        />
        <p className="m-0 text-xs text-glaze-muted [overflow-wrap:anywhere]">
          {provider === "resend"
            ? t("settings.outbound.resend", { sender })
            : provider === "cloudflare"
              ? t("settings.outbound.cloudflare", { sender })
              : t("settings.outbound.choose")}
        </p>
      </div>
      {notice && (!success || (query.data.provider === "resend" && hasKey)) && (
        <div className="flex flex-col gap-2 text-[13px]">
          <p
            role="status"
            className={`m-0 flex items-start gap-2 ${success ? "text-glaze-ok-fg" : "text-glaze-danger-fg"}`}
          >
            {success ? (
              <CheckCircle size={17} weight="fill" className="shrink-0" aria-hidden="true" />
            ) : (
              <WarningCircle size={17} weight="fill" className="shrink-0" aria-hidden="true" />
            )}
            {t(`settings.outbound.result.${notice.result}`)}
          </p>
          {notice.revokeFailed && (
            <p role="alert" className="m-0 text-glaze-danger-fg">
              {t("settings.outbound.revokeFailed")}
            </p>
          )}
        </div>
      )}
      {provider === "resend" && (
        <div className="flex flex-col gap-4 border-b border-glaze-line pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-col gap-1.5">
            <h3 className="m-0 flex items-center gap-1.5 text-sm font-semibold text-glaze-ink">
              <ShieldCheck size={18} weight="duotone" aria-hidden="true" />
              {t("settings.outbound.auto")}
            </h3>
            <p className="m-0 text-[13px] leading-relaxed text-glaze-label [overflow-wrap:anywhere]">
              <Trans
                i18nKey="settings.outbound.autoHint"
                components={{ strong: <strong className="font-bold text-glaze-ink" /> }}
              />
            </p>
            {blocked && (
              <p className="m-0 text-xs text-glaze-muted">{t("settings.outbound.pending")}</p>
            )}
            {!local && !publicOrigin && (
              <p className="m-0 text-xs text-glaze-muted">{t("settings.outbound.https")}</p>
            )}
          </div>
          <Button
            type="button"
            loading={form.connecting}
            disabled={!canStoreKey || blocked || (!local && !publicOrigin)}
            onClick={() => void form.connect()}
          >
            {t("settings.outbound.connect")}
            <ArrowUpRight size={16} weight="bold" aria-hidden="true" />
          </Button>
        </div>
      )}
      {provider === "cloudflare" && storedKey && (
        <label
          htmlFor="clear-resend-key"
          className="flex cursor-pointer items-center gap-2 text-[13px] text-glaze-ink"
        >
          <Checkbox
            id="clear-resend-key"
            checked={form.clearKey}
            onCheckedChange={(clearKey) => edit("cloudflare", { clearKey })}
          />
          {t("settings.outbound.clearKey")}
        </label>
      )}
      {provider === "resend" && (
        <Field invalid={invalid}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <FieldLabel htmlFor="resend-api-key">{t("settings.outbound.manual")}</FieldLabel>
              {hasKey && (
                <HueTag size="xs" hue="mint">
                  {keySource === "worker"
                    ? t("settings.outbound.worker")
                    : t("settings.outbound.saved")}
                </HueTag>
              )}
            </div>
            <a
              href="https://resend.com/api-keys"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-glaze-label hover:underline"
            >
              {t("settings.outbound.getKey")}
              <ArrowUpRight aria-hidden="true" size={13} weight="bold" />
            </a>
          </div>
          <Input
            id="resend-api-key"
            type="password"
            autoComplete="new-password"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={256}
            disabled={!canStoreKey}
            value={form.apiKey}
            placeholder={hasKey ? t("settings.outbound.replace") : "re_…"}
            aria-invalid={invalid}
            onChange={(ev) => edit("resend", { apiKey: ev.target.value || undefined })}
          />
          <FieldDescription className="flex items-start gap-1 [overflow-wrap:anywhere]">
            <LockSimple size={14} aria-hidden="true" className="mt-px shrink-0" />
            {!canStoreKey ? t("settings.outbound.locked") : t("settings.outbound.storage")}
          </FieldDescription>
          {keySource === "unreadable" && (
            <p role="alert" className="m-0 text-xs text-glaze-danger-fg">
              {t("settings.outbound.unreadable")}
            </p>
          )}
        </Field>
      )}
      {provider === "resend" && (
        <Field invalid={invalid}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <FieldLabel htmlFor="resend-webhook-secret">
                {t("settings.outbound.webhook")}
              </FieldLabel>
              {hasWebhook && (
                <HueTag size="xs" hue="mint">
                  {webhookSource === "worker"
                    ? t("settings.outbound.worker")
                    : t("settings.outbound.saved")}
                </HueTag>
              )}
            </div>
            <a
              href="https://resend.com/webhooks"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-glaze-label hover:underline"
            >
              {t("settings.outbound.configureWebhook")}
              <ArrowUpRight aria-hidden="true" size={13} weight="bold" />
            </a>
          </div>
          <FieldDescription>
            {publicOrigin
              ? t("settings.outbound.webhookHint")
              : t("settings.outbound.webhookLocal")}
          </FieldDescription>
          <code className="select-all break-all rounded-lg bg-glaze-bg px-2 py-1 text-xs">
            {publicOrigin}/webhooks/resend
          </code>
          <Input
            id="resend-webhook-secret"
            type="password"
            autoComplete="new-password"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={256}
            disabled={!canStoreKey || form.clearWebhook}
            value={form.webhookSecret}
            placeholder={hasWebhook ? t("settings.outbound.replace") : "whsec_…"}
            onChange={(ev) => edit("resend", { webhookSecret: ev.target.value || undefined })}
          />
          {webhookSource === "unreadable" && (
            <p role="alert" className="m-0 text-xs text-glaze-danger-fg">
              {t("settings.outbound.unreadable")}
            </p>
          )}
          {storedWebhook && (
            <label
              htmlFor="clear-webhook"
              className="flex items-center gap-2 text-[13px] text-glaze-ink"
            >
              <Checkbox
                id="clear-webhook"
                checked={form.clearWebhook}
                onCheckedChange={(clearWebhook) =>
                  edit("resend", { clearWebhook, webhookSecret: undefined })
                }
              />
              {t("settings.outbound.clearWebhook")}
            </label>
          )}
        </Field>
      )}
    </>
  );
}
