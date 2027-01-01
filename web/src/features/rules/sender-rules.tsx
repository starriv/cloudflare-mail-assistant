import { ArrowDown, ArrowUp, Plus, Trash } from "@phosphor-icons/react";
import type { SenderRule } from "@server/policy/schema";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Select, type SelectOption } from "@/components/controls";
import { Dialog } from "@/components/dialogs";
import { Button } from "@/components/ui/button";
import { HueTag } from "@/components/ui/hue-tag";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { FieldErrors } from "@/features/policy/use-policy-draft";
import { resolveLocale } from "@/i18n";
import { formatNumber } from "@/lib/format";
import { priorMatch } from "./rule-order";

function newRule(): SenderRule {
  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  return { id, enabled: true, match: "domain", value: "", action: "inbox", note: "" };
}

export interface SenderRulesProps {
  rules: SenderRule[];
  hits: Record<string, number>;
  errors: FieldErrors;
  onChange: (rules: SenderRule[]) => void;
}

export function SenderRules({ rules, hits, errors, onChange }: SenderRulesProps) {
  const { t, i18n } = useTranslation();
  const locale = resolveLocale(i18n.language);

  const [removing, setRemoving] = useState<string | null>(null);
  const target = rules.find((rule) => rule.id === removing);
  const addRef = useRef<HTMLButtonElement>(null);

  function focusRule(rule: SenderRule | undefined) {
    requestAnimationFrame(() => {
      const target = rule ? document.getElementById(`rule-value-${rule.id}`) : addRef.current;
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "center" });
    });
  }

  const matchOptions: SelectOption[] = [
    { value: "domain", label: t("rules.matchDomain") },
    { value: "address", label: t("rules.matchAddress") },
    { value: "subject", label: t("rules.matchSubject") },
  ];

  const actionOptions: SelectOption[] = [
    { value: "trust", label: t("rules.ruleActionTrust") },
    { value: "inbox", label: t("rules.ruleActionInbox") },
    { value: "quarantine", label: t("rules.ruleActionQuarantine") },
  ];

  const placeholders: Record<SenderRule["match"], string> = {
    domain: t("rules.placeholderDomain"),
    address: t("rules.placeholderAddress"),
    subject: t("rules.placeholderSubject"),
  };

  const patch = (i: number, p: Partial<SenderRule>) =>
    onChange(rules.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const move = (i: number, by: -1 | 1) => {
    const next = [...rules];
    const [r] = next.splice(i, 1);
    if (r) next.splice(i + by, 0, r);
    onChange(next);
    if (r)
      requestAnimationFrame(() => {
        const control = document.getElementById(`rule-row-${r.id}`);
        control?.focus({ preventScroll: true });
        control?.scrollIntoView({ block: "center" });
      });
  };

  return (
    <div className="@container flex flex-col gap-3">
      {rules.length === 0 ? (
        <div className="rounded-inner bg-glaze-soft px-5 py-8 text-center text-[13.5px] text-glaze-subtle">
          {t("rules.sendersEmpty")}
        </div>
      ) : (
        <ol
          className="m-0 flex list-none flex-col gap-2.5 p-0"
          aria-label={t("rules.sendersTitle")}
        >
          {rules.map((r, i) => {
            const earlier = priorMatch(rules, i);
            const err = (f: string) => errors[`senderRules.${i}.${f}`];
            const label = t("rules.ruleLabel", { index: i + 1 });
            return (
              <li
                key={r.id}
                id={`rule-row-${r.id}`}
                tabIndex={-1}
                aria-label={label}
                className="flex min-w-0 flex-col gap-3 rounded-inner border border-glaze-line bg-glaze-soft p-3 sm:p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-semibold text-glaze-ink">{label}</span>
                    <Switch
                      id={`rule-enabled-${r.id}`}
                      size="sm"
                      checked={r.enabled}
                      aria-label={`${label}: ${t("rules.enabled")}`}
                      onCheckedChange={(checked) => patch(i, { enabled: checked })}
                    />
                    <span className="text-xs text-glaze-muted">
                      {r.enabled ? t("rules.enabled") : t("rules.disabled")}
                    </span>
                  </div>
                  <div className="ml-auto flex shrink-0 items-center gap-1">
                    <HueTag hue="periwinkle" tone="neutral" size="sm" className="mr-1 tabular-nums">
                      {t("rules.hitCount", { count: formatNumber(hits[r.id] ?? 0, locale) })}
                    </HueTag>
                    <Button
                      variant="ghost"
                      size="icon"
                      title={t("rules.moveUp", { label })}
                      aria-label={t("rules.moveUp", { label })}
                      disabled={i === 0}
                      onClick={() => move(i, -1)}
                      className="size-8 pointer-coarse:size-10"
                    >
                      <ArrowUp aria-hidden="true" size={14} weight="bold" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      title={t("rules.moveDown", { label })}
                      aria-label={t("rules.moveDown", { label })}
                      disabled={i === rules.length - 1}
                      onClick={() => move(i, 1)}
                      className="size-8 pointer-coarse:size-10"
                    >
                      <ArrowDown aria-hidden="true" size={14} weight="bold" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      title={t("rules.deleteRule", { label })}
                      aria-label={t("rules.deleteRule", { label })}
                      onClick={() => {
                        if (r.value.trim() || r.note.trim()) setRemoving(r.id);
                        else {
                          onChange(rules.filter((_, j) => j !== i));
                          focusRule(rules[i + 1] ?? rules[i - 1]);
                        }
                      }}
                      className="size-8 text-glaze-subtle enabled-hover:bg-glaze-danger-bg enabled-hover:text-glaze-danger-fg pointer-coarse:size-10"
                    >
                      <Trash aria-hidden="true" size={14} weight="bold" />
                    </Button>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-2 @min-[400px]:grid-cols-[176px_minmax(0,1fr)] @min-[780px]:grid-cols-[176px_minmax(0,1.5fr)_164px_minmax(0,1fr)]">
                  <div className="min-w-0">
                    <Select
                      aria-label={`${label} · ${t("rules.matchLabel")}`}
                      value={r.match}
                      options={matchOptions}
                      size="sm"
                      surface="white"
                      onValueChange={(value) =>
                        patch(i, {
                          match: value as SenderRule["match"],
                          ...(value === "subject" && r.action === "trust"
                            ? { action: "inbox" as const }
                            : {}),
                        })
                      }
                    />
                  </div>

                  <div className="flex min-w-0 flex-col gap-1">
                    <Input
                      id={`rule-value-${r.id}`}
                      aria-label={`${label} · ${matchOptions.find((o) => o.value === r.match)?.label}`}
                      aria-describedby={err("value") ? `rule-error-${r.id}` : undefined}
                      value={r.value}
                      placeholder={placeholders[r.match]}
                      spellCheck={false}
                      autoComplete="off"
                      autoCapitalize="none"
                      autoCorrect="off"
                      inputMode={r.match === "address" ? "email" : "text"}
                      maxLength={200}
                      size="sm"
                      surface="white"
                      aria-invalid={err("value") ? true : undefined}
                      onChange={(e) => patch(i, { value: e.target.value })}
                    />
                    {err("value") && (
                      <p
                        id={`rule-error-${r.id}`}
                        role="alert"
                        className="m-0 text-[12px] font-medium text-glaze-danger-fg"
                      >
                        {err("value")}
                      </p>
                    )}
                  </div>

                  <div className="flex min-w-0 flex-col gap-1">
                    <Select
                      aria-label={`${label} · ${t("rules.colAction")}`}
                      value={r.action}
                      options={
                        r.match === "subject"
                          ? actionOptions.filter((o) => o.value !== "trust")
                          : actionOptions
                      }
                      size="sm"
                      surface="white"
                      onValueChange={(value) => patch(i, { action: value as SenderRule["action"] })}
                    />
                    {err("action") && (
                      <p role="alert" className="m-0 text-[12px] font-medium text-glaze-danger-fg">
                        {err("action")}
                      </p>
                    )}
                  </div>

                  <Input
                    aria-label={`${label} · ${t("rules.notePlaceholder")}`}
                    value={r.note}
                    maxLength={100}
                    placeholder={t("rules.notePlaceholder")}
                    size="sm"
                    surface="white"
                    onChange={(e) => patch(i, { note: e.target.value })}
                    className="min-w-0 w-full"
                  />
                </div>
                {r.match === "subject" && (
                  <p className="m-0 text-xs text-glaze-muted">{t("rules.subjectHint")}</p>
                )}
                {earlier >= 0 && (
                  <p role="status" className="m-0 text-[13px] font-medium text-glaze-label">
                    {t("rules.priorMatch", { index: earlier + 1 })}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      )}

      <div>
        <Button
          variant="secondary"
          size="sm"
          ref={addRef}
          disabled={rules.length >= 200}
          onClick={() => {
            const rule = newRule();
            onChange([...rules, rule]);
            focusRule(rule);
          }}
        >
          <Plus aria-hidden="true" size={15} weight="bold" />
          {rules.length >= 200 ? t("rules.limit") : t("rules.addRule")}
        </Button>
      </div>

      <Dialog
        open={Boolean(target)}
        onOpenChange={(open) => {
          if (!open) setRemoving(null);
        }}
        title={t("rules.removeTitle")}
        description={t("rules.removeHint")}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRemoving(null)}>
              {t("messages.cancel")}
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => {
                if (!target) return;
                const i = rules.indexOf(target);
                onChange(rules.filter((rule) => rule.id !== target.id));
                setRemoving(null);
                focusRule(rules[i + 1] ?? rules[i - 1]);
              }}
            >
              {t("rules.remove")}
            </Button>
          </div>
        }
      >
        {target && (
          <p className="m-0 rounded-inner bg-glaze-soft p-3 text-sm [overflow-wrap:anywhere]">
            {matchOptions.find((o) => o.value === target.match)?.label} ·{" "}
            <bdi>{target.value || target.note}</bdi> →{" "}
            {actionOptions.find((o) => o.value === target.action)?.label}
          </p>
        )}
      </Dialog>
      {errors.senderRules && (
        <p role="alert" className="m-0 text-[12px] font-medium text-glaze-danger-fg">
          {errors.senderRules}
        </p>
      )}
    </div>
  );
}
