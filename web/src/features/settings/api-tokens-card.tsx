import { Copy, Key, Plus, Trash } from "@phosphor-icons/react";
import type { CreatedApiToken } from "@server/api/contract";
import { API_SCOPES, type ApiScope } from "@server/domain/types";
import { type FormEvent, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { useApiTokens, useCreateApiToken, useRevokeApiToken } from "@/api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { HueTag } from "@/components/ui/hue-tag";
import { Input } from "@/components/ui/input";
import { StatusPill } from "@/components/ui/status-pill";
import { Tile } from "@/components/ui/tile";
import { useToast } from "@/components/ui/toast";
import { useDateFormat } from "@/lib/format";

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

export function ApiTokensCard() {
  const { t } = useTranslation();
  const toast = useToast();
  const fmt = useDateFormat();
  const formId = useId();

  const listQuery = useApiTokens();
  const create = useCreateApiToken();
  const revoke = useRevokeApiToken();

  const [name, setName] = useState("");
  const [pubKey, setPubKey] = useState("");
  const [scopes, setScopes] = useState<Set<ApiScope>>(() => new Set(DEFAULT_APP_SCOPES));
  const [newlyCreated, setNewlyCreated] = useState<CreatedApiToken | null>(null);
  // Private half of a generated test keypair; never sent to the server. Shown once
  // next to the issued token, because every /api/v1 request must be signed with it.
  const [testKey, setTestKey] = useState<{ publicKey: string; privateKey: string } | null>(null);
  const [createdPrivateKey, setCreatedPrivateKey] = useState<string | null>(null);

  function toggleScope(s: ApiScope, checked: boolean) {
    setScopes((prev) => {
      const next = new Set(prev);
      if (checked) next.add(s);
      else next.delete(s);
      return next;
    });
  }

  async function generateTestKey() {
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
    setPubKey(publicKey);
    setTestKey({ publicKey, privateKey: bytesToBase64(pkcs8) });
    toast({ title: t("settings.tokens.demoKeyGenerated"), status: "normal" });
  }

  async function handleCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!name.trim() || !pubKey.trim() || scopes.size === 0) return;
    try {
      const res = await create.mutateAsync({
        name: name.trim(),
        devicePublicKey: pubKey.trim(),
        scopes: [...scopes],
      });
      setNewlyCreated(res);
      setCreatedPrivateKey(
        testKey && testKey.publicKey === pubKey.trim() ? testKey.privateKey : null,
      );
      setTestKey(null);
      setName("");
      setPubKey("");
    } catch (err) {
      toast({
        title: t("settings.tokens.actionFailed", {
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
        setNewlyCreated(null);
        setCreatedPrivateKey(null);
      }
      toast({ title: t("settings.tokens.revokeSuccess"), status: "normal" });
    } catch (err) {
      toast({
        title: t("settings.tokens.actionFailed", {
          message: err instanceof Error ? err.message : String(err),
        }),
        status: "error",
      });
    }
  }

  const items = listQuery.data?.items ?? [];

  return (
    <Tile size="f" tone="white" aria-labelledby="h-api-tokens" className="gap-5">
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
        className="flex flex-col gap-4 rounded-inner bg-glaze-soft p-4"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
            <div className="flex items-center justify-between gap-2">
              <FieldLabel htmlFor={`${formId}-pubkey`}>
                {t("settings.tokens.pubKeyLabel")}
              </FieldLabel>
              <button
                type="button"
                onClick={() => void generateTestKey()}
                className="cursor-pointer text-[11.5px] font-semibold text-glaze-active-icon hover:underline"
              >
                {t("settings.tokens.generateDemoKey")}
              </button>
            </div>
            <Input
              id={`${formId}-pubkey`}
              name="devicePublicKey"
              surface="white"
              required
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={pubKey}
              placeholder={t("settings.tokens.pubKeyPlaceholder")}
              onChange={(e) => setPubKey(e.target.value)}
            />
          </Field>
        </div>

        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="mb-1 text-[12.5px] font-semibold text-glaze-ink">
            {t("settings.tokens.scopesLabel")}
          </legend>
          <div className="flex flex-wrap items-center gap-4">
            {API_SCOPES.map((scope) => (
              <Checkbox
                key={scope}
                checked={scopes.has(scope)}
                onCheckedChange={(checked) => toggleScope(scope, Boolean(checked))}
                label={scope}
              />
            ))}
          </div>
        </fieldset>

        <div className="flex justify-end">
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={create.isPending || !name.trim() || !pubKey.trim() || scopes.size === 0}
          >
            <Plus size={14} weight="bold" aria-hidden="true" />
            {create.isPending ? t("settings.tokens.creatingBtn") : t("settings.tokens.createBtn")}
          </Button>
        </div>
      </form>

      {newlyCreated && (
        <div
          role="status"
          className="flex flex-col gap-2 rounded-inner border border-glaze-accent/40 bg-glaze-active-bg p-4"
        >
          <span className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-glaze-active-fg">
            <Key size={15} weight="fill" aria-hidden="true" />
            {t("settings.tokens.createdTitle")}
          </span>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <code className="rounded bg-glaze-popup px-3 py-1.5 font-glaze-mono text-[12.5px] font-semibold text-glaze-ink [overflow-wrap:anywhere]">
              {newlyCreated.token}
            </code>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                void navigator.clipboard?.writeText(newlyCreated.token).then(() => {
                  toast({ title: t("settings.tokens.copiedToken"), status: "normal" });
                });
              }}
            >
              <Copy size={14} weight="bold" aria-hidden="true" />
              {t("common.copy")}
            </Button>
          </div>
          {createdPrivateKey && (
            <>
              <span className="mt-1 text-[12.5px] font-bold text-glaze-active-fg">
                {t("settings.tokens.testPrivateKeyTitle")}
              </span>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <code className="min-w-0 flex-1 rounded bg-glaze-popup px-3 py-1.5 font-glaze-mono text-[12px] text-glaze-ink [overflow-wrap:anywhere]">
                  {createdPrivateKey}
                </code>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    void navigator.clipboard?.writeText(createdPrivateKey).then(() => {
                      toast({ title: t("settings.tokens.copiedPrivateKey"), status: "normal" });
                    });
                  }}
                >
                  <Copy size={14} weight="bold" aria-hidden="true" />
                  {t("common.copy")}
                </Button>
              </div>
            </>
          )}
        </div>
      )}

      {listQuery.isPending ? (
        <p className="m-0 text-[13px] text-glaze-subtle">{t("common.loading")}</p>
      ) : items.length === 0 ? (
        <p className="m-0 text-[13px] text-glaze-muted">{t("settings.tokens.empty")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {items.map((tk) => {
            const revoked = Boolean(tk.revokedAt);
            return (
              <li
                key={tk.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-inner border border-glaze-line/60 bg-glaze-soft px-4 py-3"
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[14px] font-semibold text-glaze-ink">{tk.name}</span>
                    <code className="font-glaze-mono text-[12px] text-glaze-muted">
                      {tk.tokenPrefix}…
                    </code>
                    <StatusPill status={revoked ? "disabled" : "normal"} size="sm">
                      {revoked
                        ? t("settings.tokens.revokedBadge")
                        : t("settings.tokens.activeBadge")}
                    </StatusPill>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-glaze-subtle">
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
                    onClick={() => void handleRevoke(tk.id)}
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
    </Tile>
  );
}
