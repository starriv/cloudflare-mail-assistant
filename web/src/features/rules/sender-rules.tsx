import { ArrowDown, ArrowUp, Plus, Trash } from "@phosphor-icons/react";
import type { SenderRule } from "@server/policy/schema";
import { cn } from "cn";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { HueTag } from "@/components/ui/hue-tag";
import { Input } from "@/components/ui/input";
import { Select, type SelectOption } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { FieldErrors } from "@/features/policy/use-policy-draft";
import { resolveLocale } from "@/i18n";
import { formatNumber } from "@/lib/format";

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
  };

  return (
    <div className="flex flex-col gap-3">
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
            const err = (f: string) => errors[`senderRules.${i}.${f}`];
            const label = t("rules.ruleLabel", { index: i + 1 });
            return (
              <li
                key={r.id}
                className={cn(
                  "flex flex-col gap-2 rounded-inner bg-glaze-soft px-4 py-3 transition-opacity",
                  !r.enabled && "opacity-60",
                )}
              >
                <div className="flex flex-wrap items-start gap-2.5">
                  <div className="mt-1.5 flex items-center gap-2">
                    <Switch
                      id={`rule-enabled-${r.id}`}
                      size="sm"
                      checked={r.enabled}
                      aria-label={`${label}: ${t("rules.enabled")}`}
                      onCheckedChange={(checked) => patch(i, { enabled: checked })}
                    />
                  </div>

                  <div className="w-[144px] shrink-0">
                    <Select
                      ariaLabel={`${label} · ${t("rules.matchLabel")}`}
                      value={r.match}
                      options={matchOptions}
                      size="sm"
                      surface="white"
                      onValueChange={(value) => patch(i, { match: value as SenderRule["match"] })}
                    />
                  </div>

                  <div className="flex min-w-[170px] flex-1 basis-[180px] flex-col gap-1">
                    <Input
                      aria-label={`${label} · ${placeholders[r.match]}`}
                      value={r.value}
                      placeholder={placeholders[r.match]}
                      spellCheck={false}
                      inputSize="sm"
                      surface="white"
                      aria-invalid={err("value") ? true : undefined}
                      onChange={(e) => patch(i, { value: e.target.value })}
                    />
                    {err("value") && (
                      <p role="alert" className="m-0 text-[12px] font-medium text-glaze-danger-fg">
                        {err("value")}
                      </p>
                    )}
                  </div>

                  <div className="flex w-[156px] shrink-0 flex-col gap-1 max-sm:w-full">
                    <Select
                      ariaLabel={`${label} · ${t("rules.colAction")}`}
                      value={r.action}
                      options={actionOptions}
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
                    inputSize="sm"
                    surface="white"
                    onChange={(e) => patch(i, { note: e.target.value })}
                    className="max-w-[200px] flex-1 basis-[130px]"
                  />

                  <div className="ml-auto flex shrink-0 items-center gap-1">
                    <HueTag hue="periwinkle" tone="neutral" size="sm" className="mr-1 tabular-nums">
                      {t("rules.hitCount", { count: formatNumber(hits[r.id] ?? 0, locale) })}
                    </HueTag>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t("rules.moveUp", { label })}
                      disabled={i === 0}
                      onClick={() => move(i, -1)}
                      className="h-8 w-8"
                    >
                      <ArrowUp aria-hidden="true" size={14} weight="bold" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t("rules.moveDown", { label })}
                      disabled={i === rules.length - 1}
                      onClick={() => move(i, 1)}
                      className="h-8 w-8"
                    >
                      <ArrowDown aria-hidden="true" size={14} weight="bold" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t("rules.deleteRule", { label })}
                      onClick={() => onChange(rules.filter((_, j) => j !== i))}
                      className="h-8 w-8 text-glaze-subtle hover:text-glaze-danger-fg"
                    >
                      <Trash aria-hidden="true" size={14} weight="bold" />
                    </Button>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <div>
        <Button variant="secondary" size="sm" onClick={() => onChange([...rules, newRule()])}>
          <Plus aria-hidden="true" size={15} weight="bold" />
          {t("rules.addRule")}
        </Button>
      </div>

      {errors.senderRules && (
        <p role="alert" className="m-0 text-[12px] font-medium text-glaze-danger-fg">
          {errors.senderRules}
        </p>
      )}
    </div>
  );
}
