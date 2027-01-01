import { Copy, Plus, Trash } from "@phosphor-icons/react";
import type { CreatedApiToken } from "@server/api/contract";
import { API_SCOPES, type ApiScope } from "@server/domain/types";
import { type FormEvent, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useApiTokens, useCreateApiToken, useRevokeApiToken } from "@/api";
import { AlertBannerCard } from "@/components/cards/alert-banner-card";
import { Checkbox } from "@/components/controls";
import { AlertDialog } from "@/components/dialogs";
import * as Alert from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { HueTag } from "@/components/ui/hue-tag";
import { Input } from "@/components/ui/input";
import { StatusPill } from "@/components/ui/status-pill";
import { Tile } from "@/components/ui/tile";
import { useToast } from "@/components/ui/toast";
import { useDateFormat } from "@/lib/format";
import { useUnsavedWork } from "@/lib/unsaved-work";
import { useCopy } from "@/lib/use-copy";

import { tokenStatus, validPublicKeyFormat } from "./token-fields";

const DEFAULT_APP_SCOPES: ApiScope[] = [
  "mail:read",
  "mail:write",
  "mail:send",
  "policy:read",
  "policy:write",
];

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Keep only manually entered pairing fields while switching settings sections.
// Generated test keys and one-time secrets still disappear on unmount.
export function usePairingDraft() {
  const [name, setName] = useState("");
  const [pubKey, setPubKey] = useState("");
  const [scopes, setScopes] = useState<Set<ApiScope>>(() => new Set(DEFAULT_APP_SCOPES));
  return { name, setName, pubKey, setPubKey, scopes, setScopes };
}

export function ApiTokensCard({ pairing }: { pairing: ReturnType<typeof usePairingDraft> }) {
  const { t } = useTranslation();
  const toast = useToast();
  const copy = useCopy();
  const fmt = useDateFormat();
  const formId = useId();

  const listQuery = useApiTokens();
  const create = useCreateApiToken();
  const revoke = useRevokeApiToken();

  const { name, setName, pubKey: manualKey, setPubKey, scopes, setScopes } = pairing;
  const [target, setTarget] = useState<{ id: string; name: string } | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [newlyCreated, setNewlyCreated] = useState<CreatedApiToken | null>(null);
  useUnsavedWork(newlyCreated !== null);
  // Private half of a generated test keypair; never sent to the server. Shown once
  // next to the issued token, because every /api/v1 request must be signed with it.
  const [testKey, setTestKey] = useState<{ publicKey: string; privateKey: string } | null>(null);
  const [createdPrivateKey, setCreatedPrivateKey] = useState<string | null>(null);

  const pubKey = testKey?.publicKey ?? manualKey;
  const [generating, setGenerating] = useState(false);
  const invalidKey = !!pubKey.trim() && !validPublicKeyFormat(pubKey);
  const inputRef = useRef<HTMLInputElement>(null);
  const labels: Record<ApiScope, string> = {
    "mail:read": t("settings.tokens.read"),
    "mail:write": t("settings.tokens.write"),
    "mail:send": t("settings.tokens.send"),
    "policy:read": t("settings.tokens.readPolicy"),
    "policy:write": t("settings.tokens.writePolicy"),
    admin: t("settings.tokens.admin"),
  };

  function dismissSecrets() {
    setRevealed(false);
    setNewlyCreated(null);
    setCreatedPrivateKey(null);
  }

  function toggleScope(s: ApiScope, checked: boolean) {
    setScopes((prev) => {
      const next = new Set(prev);
      if (checked) next.add(s);
      else next.delete(s);
      return next;
    });
  }

  async function generateTestKey() {
    setGenerating(true);
    try {
      const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
        "sign",
        "verify",
      ])) as CryptoKeyPair;
      const raw = new Uint8Array(
        (await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer,
      );
      const pkcs8 = new Uint8Array(
        (await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer,
      );
      const publicKey = bytesToBase64Url(raw);
      setTestKey({ publicKey, privateKey: bytesToBase64(pkcs8) });
      toast({ title: t("settings.tokens.demoKeyGenerated"), status: "normal" });
    } catch {
      toast({ title: t("settings.tokens.generateError"), status: "error" });
    } finally {
      setGenerating(false);
    }
  }

  async function handleCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (
      invalidKey ||
      generating ||
      create.isPending ||
      newlyCreated ||
      !name.trim() ||
      !pubKey.trim() ||
      scopes.size === 0
    )
      return;
    try {
      const res = await create.mutateAsync({
        name: name.trim(),
        devicePublicKey: pubKey.trim(),
        scopes: [...scopes],
      });
      create.reset();
      setRevealed(false);
      setNewlyCreated(res);
      setCreatedPrivateKey(
        testKey && testKey.publicKey === pubKey.trim() ? testKey.privateKey : null,
      );
      setTestKey(null);
      toggleScope("admin", false);
      setName("");
      setPubKey("");
    } catch (err) {
      toast({
        title: t("common.actionFailed", {
          message: err instanceof Error ? err.message : String(err),
        }),
        status: "error",
      });
    }
  }

  async function handleRevoke(id: string) {
    try {
      await revoke.mutateAsync(id);
      if (newlyCreated?.id === id) {
        dismissSecrets();
      }
      toast({ title: t("settings.tokens.revokeSuccess"), status: "normal" });
    } catch (err) {
      toast({
        title: t("common.actionFailed", {
          message: err instanceof Error ? err.message : String(err),
        }),
        status: "error",
      });
    }
  }

  const items = listQuery.data?.items ?? [];

  return (
    <Tile
      render={<section />}
      size="f"
      tone="white"
      aria-labelledby="h-api-tokens"
      className="gap-5"
    >
      <header className="flex flex-col gap-0.5">
        <h2
          id="h-api-tokens"
          className="m-0 font-glaze-display text-[17.5px] font-extrabold text-glaze-ink"
        >
          {t("settings.tokens.title")}
        </h2>
        <p className="m-0 text-[12.5px] text-glaze-muted">{t("settings.tokens.desc")}</p>
      </header>

      <form
        method="post"
        onSubmit={handleCreate}
        aria-labelledby="h-api-tokens"
        inert={create.isPending}
        aria-busy={create.isPending}
        className="@container flex flex-col gap-4 rounded-inner bg-glaze-soft p-4"
      >
        <div className="grid grid-cols-1 gap-4 @min-[740px]:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
          <Field>
            <FieldLabel htmlFor={`${formId}-name`}>{t("settings.tokens.nameLabel")}</FieldLabel>
            <Input
              id={`${formId}-name`}
              name="deviceName"
              surface="white"
              required
              maxLength={80}
              value={name}
              placeholder={t("settings.tokens.namePlaceholder")}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>

          <Field>
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <FieldLabel htmlFor={`${formId}-pubkey`}>
                {t("settings.tokens.pubKeyLabel")}
              </FieldLabel>
              <Button
                variant="ghost"
                size="sm"
                type="button"
                disabled={generating}
                onClick={() => {
                  if (testKey) {
                    setTestKey(null);
                    inputRef.current?.focus();
                  } else void generateTestKey();
                }}
                className="px-2 font-semibold text-glaze-active-icon"
              >
                {t(testKey ? "settings.tokens.useDeviceKey" : "settings.tokens.generateDemoKey")}
              </Button>
            </div>
            <Input
              id={`${formId}-pubkey`}
              ref={inputRef}
              readOnly={!!testKey || generating}
              aria-invalid={invalidKey || undefined}
              aria-describedby={`${formId}-hint`}
              name="devicePublicKey"
              surface="white"
              required
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={pubKey}
              placeholder={t("settings.tokens.pubKeyPlaceholder")}
              onChange={(e) => {
                setTestKey(null);
                setPubKey(e.target.value);
              }}
            />
            <p
              id={`${formId}-hint`}
              className={
                invalidKey ? "m-0 text-xs text-glaze-danger-fg" : "m-0 text-xs text-glaze-muted"
              }
            >
              {t(
                invalidKey
                  ? "settings.tokens.keyError"
                  : testKey
                    ? "settings.tokens.demoHint"
                    : "settings.tokens.keyHint",
              )}
            </p>
          </Field>
        </div>

        <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
          <legend className="mb-1 text-[12.5px] font-semibold text-glaze-ink">
            {t("settings.tokens.scopesLabel")}
          </legend>
          <div className="grid grid-cols-1 gap-x-3 @min-[340px]:grid-cols-2 @min-[640px]:grid-cols-3">
            {API_SCOPES.map((scope) => (
              <Checkbox
                key={scope}
                checked={scopes.has(scope)}
                onCheckedChange={(checked) => toggleScope(scope, Boolean(checked))}
                label={labels[scope]}
                description={scope}
              />
            ))}
          </div>
          {scopes.size === 0 && (
            <p role="alert" className="m-0 text-xs text-glaze-danger-fg">
              {t("settings.tokens.selectScope")}
            </p>
          )}
          {scopes.has("admin") && (
            <p
              role="status"
              className="m-0 rounded-inner bg-glaze-warn-bg p-3 text-xs text-glaze-warn-fg"
            >
              {t("settings.tokens.adminHint")}
            </p>
          )}
        </fieldset>

        <div className="flex justify-end">
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={
              create.isPending ||
              invalidKey ||
              generating ||
              !name.trim() ||
              !pubKey.trim() ||
              scopes.size === 0
            }
          >
            <Plus size={14} weight="bold" aria-hidden="true" />
            {create.isPending ? t("settings.tokens.creatingBtn") : t("settings.tokens.createBtn")}
          </Button>
        </div>
      </form>

      {create.isPending && (
        <Alert.AlertDialog open>
          <Alert.AlertDialogContent>
            <Alert.AlertDialogTitle>{t("settings.tokens.creatingBtn")}</Alert.AlertDialogTitle>
          </Alert.AlertDialogContent>
        </Alert.AlertDialog>
      )}
      {newlyCreated && (
        <Alert.AlertDialog open>
          <Alert.AlertDialogContent className="flex flex-col gap-3 max-sm:p-4">
            <Alert.AlertDialogTitle>{t("settings.tokens.createdTitle")}</Alert.AlertDialogTitle>
            <Alert.AlertDialogDescription className="[overflow-wrap:anywhere]">
              {t("settings.tokens.secretHint", { name: newlyCreated.name })}
            </Alert.AlertDialogDescription>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <code className="rounded bg-glaze-popup px-3 py-1.5 font-glaze-mono text-[12.5px] font-semibold text-glaze-ink [overflow-wrap:anywhere]">
                {revealed ? newlyCreated.token : "••••••••••••"}
              </code>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void copy(newlyCreated.token, t("settings.tokens.copiedToken"))}
              >
                <Copy size={14} weight="bold" aria-hidden="true" />
                {t("settings.tokens.copyToken")}
              </Button>
            </div>
            {createdPrivateKey && (
              <>
                <span className="mt-1 text-[12.5px] font-bold text-glaze-active-fg">
                  {t("settings.tokens.testPrivateKeyTitle")}
                </span>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <code className="min-w-0 w-full rounded bg-glaze-popup px-3 py-1.5 font-glaze-mono text-[12px] text-glaze-ink [overflow-wrap:anywhere]">
                    {revealed ? createdPrivateKey : "••••••••••••"}
                  </code>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      void copy(createdPrivateKey, t("settings.tokens.copiedPrivateKey"))
                    }
                  >
                    <Copy size={14} weight="bold" aria-hidden="true" />
                    {t("settings.tokens.copyPrivateKey")}
                  </Button>
                </div>
              </>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setRevealed((v) => !v)}
              >
                {revealed ? t("settings.tokens.mask") : t("settings.tokens.reveal")}
              </Button>
              <Button type="button" variant="primary" size="sm" onClick={dismissSecrets}>
                {t("settings.tokens.dismiss")}
              </Button>
            </div>
          </Alert.AlertDialogContent>
        </Alert.AlertDialog>
      )}

      {listQuery.isPending ? (
        <p className="m-0 text-[13px] text-glaze-subtle">{t("common.loading")}</p>
      ) : listQuery.isError ? (
        <AlertBannerCard
          tone="coral"
          title={t("settings.tokens.listFailed")}
          description={listQuery.error.message}
          actionLabel={t("common.retry")}
          onAction={() => void listQuery.refetch()}
        />
      ) : items.length === 0 ? (
        <p className="m-0 text-[13px] text-glaze-muted">{t("settings.tokens.empty")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {items.map((tk) => {
            const state = tokenStatus(tk, Date.now());
            const revoked = state === "revoked";
            return (
              <li
                key={tk.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-inner border border-glaze-line/60 bg-glaze-soft px-4 py-3"
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[14px] font-semibold text-glaze-ink [overflow-wrap:anywhere]">
                      {tk.name}
                    </span>
                    <code className="font-glaze-mono text-[12px] text-glaze-muted">
                      {tk.tokenPrefix}…
                    </code>
                    <StatusPill status={state === "active" ? "normal" : "disabled"} size="sm">
                      {revoked
                        ? t("settings.tokens.revokedBadge")
                        : state === "expired"
                          ? t("settings.tokens.expired")
                          : t("settings.tokens.activeBadge")}
                    </StatusPill>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-glaze-subtle">
                    <span>{t("settings.tokens.createdAt", { time: fmt.short(tk.createdAt) })}</span>
                    {tk.expiresAt && (
                      <span>
                        {t("settings.tokens.expiresAt", { time: fmt.full(tk.expiresAt) })}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-glaze-subtle">
                    {tk.scopes.map((s) => (
                      <HueTag key={s} tone="neutral" size="xs">
                        {s}
                      </HueTag>
                    ))}
                    <span>
                      ·{" "}
                      {tk.lastUsedAt
                        ? t("settings.tokens.lastUsed", { time: fmt.short(tk.lastUsedAt) })
                        : t("settings.tokens.neverUsed")}
                    </span>
                  </div>
                </div>

                {!revoked && (
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    disabled={revoke.isPending}
                    aria-label={t("settings.tokens.revokeDevice", { name: tk.name })}
                    onClick={() => setTarget({ id: tk.id, name: tk.name })}
                  >
                    <Trash size={14} weight="bold" aria-hidden="true" />
                    {t("settings.tokens.revokeBtn")}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <AlertDialog
        open={target !== null}
        onOpenChange={(open) => {
          if (!open) setTarget(null);
        }}
        title={t("settings.tokens.revokeTitle")}
        description={
          <span className="[overflow-wrap:anywhere]">
            {t("settings.tokens.revokeDesc", { name: target?.name ?? "" })}
          </span>
        }
        cancelLabel={t("messages.cancel")}
        confirmLabel={t("settings.tokens.revokeBtn")}
        onConfirm={() => {
          if (!target || revoke.isPending) return;
          setTarget(null);
          void handleRevoke(target.id);
        }}
      />
    </Tile>
  );
}
