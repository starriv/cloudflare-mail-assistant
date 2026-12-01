import type {
  ConflictBody,
  FieldIssue,
  ValidationBody,
  VersionMeta,
} from "@server/dashboard/contract";
import { POLICY_SCHEMAS, type PolicyData, type PolicyKind } from "@server/policy/schema";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "@/api/client";
import { useSavePolicy } from "@/api/queries";
import { useToast } from "@/components/ui/toast";
import { type Locale, localizeValidationMessage, resolveLocale } from "@/i18n";
import { setNavigationGuard } from "@/lib/url-state";

export type FieldErrors = Record<string, string>;

export interface SaveFeedback {
  kind: "saved" | "conflict" | "invalid" | "error";
  message: string;
  latest?: VersionMeta | null;
}

function toErrors(issues: FieldIssue[], locale: Locale): FieldErrors {
  const out: FieldErrors = {};
  for (const i of issues) {
    out[i.path] ??= localizeValidationMessage(i.message, locale);
  }
  return out;
}

export function usePolicyDraft<K extends PolicyKind>(
  kind: K,
  server: { data: PolicyData[K]; version: VersionMeta | null } | undefined,
) {
  const { t, i18n } = useTranslation();
  const locale = resolveLocale(i18n.language);
  const [draft, setDraft] = useState<PolicyData[K] | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [feedback, setFeedback] = useState<SaveFeedback | null>(null);
  const [loadedFrom, setLoadedFrom] = useState<string | null>(null);
  const save = useSavePolicy(kind);
  const toast = useToast();

  const serverKey = server ? `${server.version?.version ?? 0}` : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only on server version bump
  useEffect(() => {
    if (server) {
      setDraft(structuredClone(server.data));
      setErrors({});
      setLoadedFrom(null);
    }
  }, [serverKey]);

  const dirty = useMemo(
    () =>
      draft !== null &&
      server !== undefined &&
      JSON.stringify(draft) !== JSON.stringify(server.data),
    [draft, server],
  );

  useEffect(() => {
    setNavigationGuard(dirty ? () => true : null);
    if (!dirty) return () => setNavigationGuard(null);
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      setNavigationGuard(null);
    };
  }, [dirty]);

  const validate = useCallback(
    (next: PolicyData[K]) => {
      const r = POLICY_SCHEMAS[kind].safeParse(next);
      return r.success
        ? {}
        : toErrors(
            r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
            locale,
          );
    },
    [kind, locale],
  );

  const update = useCallback(
    (fn: (d: PolicyData[K]) => PolicyData[K]) => {
      setDraft((d) => {
        if (!d) return d;
        const next = fn(d);
        setErrors((prev) => (Object.keys(prev).length ? validate(next) : prev));
        return next;
      });
      setFeedback((f) => (f?.kind === "saved" ? null : f));
    },
    [validate],
  );

  const reset = useCallback(() => {
    if (server) setDraft(structuredClone(server.data));
    setErrors({});
    setFeedback(null);
    setLoadedFrom(null);
  }, [server]);

  const load = useCallback((data: PolicyData[K], label: string) => {
    setDraft(structuredClone(data));
    setErrors({});
    setFeedback(null);
    setLoadedFrom(label);
  }, []);

  const submit = useCallback(
    async (note: string, onValidationFail?: (errs: FieldErrors) => void): Promise<boolean> => {
      if (!draft || !server) return false;
      const found = validate(draft);
      setErrors(found);
      if (Object.keys(found).length) {
        onValidationFail?.(found);
        setFeedback({
          kind: "invalid",
          message: t("policy.errorCount", { count: Object.keys(found).length }),
        });
        focusFirstError();
        return false;
      }
      try {
        const res = await save.mutateAsync({
          baseVersion: server.version?.version ?? 0,
          data: draft,
          note: note || (loadedFrom ? t("policy.loadedSaveNote", { label: loadedFrom }) : ""),
        });
        setFeedback(null);
        toast({
          title: t("policy.savedToast", { version: res.version.version }),
          status: "normal",
        });
        return true;
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          const body = err.body as ConflictBody | null;
          setFeedback({
            kind: "conflict",
            message: t("policy.conflictError"),
            latest: body?.latest ?? null,
          });
        } else if (err instanceof ApiError && err.status === 422) {
          const body = err.body as ValidationBody | null;
          const mapped = toErrors(body?.issues ?? [], locale);
          setErrors(mapped);
          onValidationFail?.(mapped);
          setFeedback({ kind: "invalid", message: err.message });
          focusFirstError();
        } else {
          setFeedback({
            kind: "error",
            message: t("policy.saveFailed", {
              message: err instanceof Error ? err.message : String(err),
            }),
          });
        }
        return false;
      }
    },
    [draft, server, validate, save, loadedFrom, toast, t, locale],
  );

  return {
    draft,
    update,
    errors,
    dirty,
    reset,
    load,
    loadedFrom,
    submit,
    saving: save.isPending,
    feedback,
    clearFeedback: () => setFeedback(null),
  };
}

export type PolicyDraft<K extends PolicyKind> = ReturnType<typeof usePolicyDraft<K>>;

function focusFirstError() {
  requestAnimationFrame(() => {
    const el = document.querySelector<HTMLElement>(
      "[aria-invalid='true'], input[data-invalid], textarea[data-invalid]",
    );
    el?.focus();
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
  });
}
