import type { Category } from "@server/domain/types";
import type { CategoryPolicy, Rules } from "@server/policy/schema";
import { useTranslation } from "react-i18next";
import { HueTag } from "@/components/ui/hue-tag";
import { Select, type SelectOption } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { FieldErrors } from "@/features/policy/use-policy-draft";
import { CATEGORY_ORDER, categoryHue } from "@/lib/labels";

export interface CategoryTableProps {
  categories: Rules["categories"];
  errors: FieldErrors;
  tiered: boolean;
  onChange: (category: Category, patch: Partial<CategoryPolicy>) => void;
}

export function CategoryTable({ categories, errors, tiered, onChange }: CategoryTableProps) {
  const { t } = useTranslation();
  const actionOptions: SelectOption[] = [
    { value: "forward", label: t("domain.actions.forward") },
    { value: "digest", label: t("domain.actions.digest") },
    { value: "quarantine", label: t("domain.actions.quarantine") },
  ];

  return (
    <div className="flex flex-col">
      <div
        aria-hidden="true"
        className="grid grid-cols-[116px_minmax(0,1fr)_156px_84px] gap-3 border-b border-glaze-divider pb-2.5 text-[11px] font-bold tracking-[0.04em] text-glaze-subtle uppercase max-md:hidden"
      >
        <span>{t("rules.colCategory")}</span>
        <span>{t("rules.colDefinition")}</span>
        <span>{t("rules.colAction")}</span>
        <span className="text-center">{t("rules.colReview")}</span>
      </div>

      <ul className="m-0 flex list-none flex-col divide-y divide-glaze-divider p-0">
        {CATEGORY_ORDER.map((c) => {
          const p = categories[c];
          const name = t(`domain.categories.${c}`);
          const err = errors[`categories.${c}.description`];
          return (
            <li
              key={c}
              className="grid grid-cols-[116px_minmax(0,1fr)_156px_84px] items-start gap-3 py-3 max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-2.5"
            >
              <div className="pt-1.5 max-md:order-1">
                <HueTag hue={categoryHue(c)} size="sm">
                  {name}
                </HueTag>
              </div>

              <div className="flex flex-col gap-1 max-md:order-3 max-md:col-span-2">
                <Textarea
                  aria-label={`${name}: ${t("rules.colDefinition")}`}
                  value={p.description}
                  maxLength={300}
                  rows={2}
                  surface="soft"
                  aria-invalid={err ? true : undefined}
                  onChange={(e) => onChange(c, { description: e.target.value })}
                  className="min-h-14 py-2 text-[13px]"
                />
                {err && (
                  <p role="alert" className="m-0 text-[12px] font-medium text-glaze-danger-fg">
                    {err}
                  </p>
                )}
              </div>

              <div className="max-md:order-4 max-md:col-span-2">
                <Select
                  ariaLabel={`${name}: ${t("rules.colAction")}`}
                  value={p.action}
                  options={actionOptions}
                  size="sm"
                  surface="soft"
                  onValueChange={(value) =>
                    onChange(c, { action: value as CategoryPolicy["action"] })
                  }
                />
              </div>

              <div className="flex justify-center pt-1.5 max-md:order-2 max-md:justify-self-end max-md:pt-0">
                <Switch
                  size="sm"
                  hue="periwinkle"
                  checked={p.review}
                  disabled={!tiered}
                  onCheckedChange={(checked) => onChange(c, { review: checked })}
                  aria-label={`${name}: ${t("rules.colReview")}`}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
