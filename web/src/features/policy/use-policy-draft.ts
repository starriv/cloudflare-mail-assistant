import type { FieldIssue, PolicyMeta } from "@server/dashboard/contract";
import { POLICY_SCHEMAS, type PolicyData, type PolicyKind } from "@server/policy/schema";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { isConflictError, isValidationError, useReloadPolicy, useSavePolicy } from "@/api";
import { useToast } from "@/components/ui/toast";
import { type Locale, localizeValidationMessage, resolveLocale } from "@/i18n";
import { setNavigationGuard } from "@/lib/url-state";

export type FieldErrors = Record<string, string>;

export interface SaveFeedback {
  kind: "saved" | "conflict" | "invalid" | "error";
  message: string;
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
  server: { data: PolicyData[K]; meta: PolicyMeta | null } | undefined,
  options: { manageGuard?: boolean } = {},
) {
  const manageGuard = options.manageGuard ?? true;
  const { t, i18n } = useTranslation();
  const locale = resolveLocale(i18n.language);
  const [draft, setDraft] = useState<PolicyData[K] | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [feedback, setFeedback] = useState<SaveFeedback | null>(null);
  const [loadedFrom, setLoadedFrom] = useState<string | null>(null);
  const save = useSavePolicy(kind);
  const reloadPolicy = useReloadPolicy(kind);
  const toast = useToast();

  const serverKey = server ? (server.meta?.updatedAt ?? "default") : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when saved server snapshot changes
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
    if (!manageGuard) return;
    setNavigationGuard(dirty ? () => true : null);
    if (!dirty) return () => setNavigationGuard(null);
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      setNavigationGuard(null);
    };
  }, [dirty, manageGuard]);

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

  const reloadLatest = useCallback(() => {
    setFeedback(null);
    void reloadPolicy();
  }, [reloadPolicy]);

  const load = useCallback((data: PolicyData[K], label: string) => {
    setDraft(structuredClone(data));
    setErrors({});
    setFeedback(null);
    setLoadedFrom(label);
  }, []);

  const validateDraft = useCallback(
    (onValidationFail?: (errs: FieldErrors) => void): boolean => {
      if (!draft) return false;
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
      return true;
    },
    [draft, validate, t],
  );

  const submit = useCallback(
    async (
      onValidationFail?: (errs: FieldErrors) => void,
      opts?: { silentSuccessToast?: boolean },
    ): Promise<boolean> => {
      if (!draft || !server) return false;
      if (!validateDraft(onValidationFail)) return false;
      try {
        await save.mutateAsync({ data: draft, baseUpdatedAt: server.meta?.updatedAt ?? null });
        setFeedback(null);
        if (!opts?.silentSuccessToast) {
          toast({
            title: t("policy.savedToast"),
            status: "normal",
          });
        }
        return true;
      } catch (err) {
        if (isConflictError(err)) {
          const latest = err.body?.latest;
          setFeedback({
            kind: "conflict",
            message: latest
              ? t("policy.conflictBy", { by: latest.updatedBy })
              : t("policy.conflictError"),
          });
        } else if (isValidationError(err)) {
          const mapped = toErrors(err.body?.issues ?? [], locale);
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
    [draft, server, validateDraft, save, toast, t, locale],
  );

  return {
    draft,
    update,
    errors,
    dirty,
    reset,
    reloadLatest,
    load,
    loadedFrom,
    validateDraft,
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
