import { MagnifyingGlass, X } from "@phosphor-icons/react";
import type { Action } from "@server/domain/types";
import { ACTIONS } from "@server/domain/types";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, type SelectOption } from "@/components/ui/select";
import { CATEGORY_ORDER } from "@/lib/labels";
import type { Filters, ViewState } from "@/lib/url-state";

const ALL_VALUE = "__all__";

export interface MessageFiltersProps {
  filters: Filters;
  onChange: (patch: Partial<ViewState>, opts?: { replace?: boolean }) => void;
}

export function MessageFilters({ filters, onChange }: MessageFiltersProps) {
  const { t } = useTranslation();
  const [q, setQ] = useState(filters.q);

  useEffect(() => setQ(filters.q), [filters.q]);

  useEffect(() => {
    const next = q.trim();
    if (next === filters.q) return;
    const tId = setTimeout(() => onChange({ q: next }, { replace: true }), 300);
    return () => clearTimeout(tId);
  }, [q, filters.q, onChange]);

  const actionOptions: SelectOption[] = [
    { value: ALL_VALUE, label: t("messages.allActions") },
    ...ACTIONS.map((a: Action) => ({ value: a, label: t(`domain.actions.${a}`) })),
  ];

  const categoryOptions: SelectOption[] = [
    { value: ALL_VALUE, label: t("messages.allCategories") },
    ...CATEGORY_ORDER.map((c) => ({ value: c, label: t(`domain.categories.${c}`) })),
  ];

  return (
    <search>
      <form className="flex flex-wrap items-center gap-2.5" onSubmit={(e) => e.preventDefault()}>
        <Input
          aria-label={t("messages.searchAria")}
          name="q"
          placeholder={t("messages.searchPlaceholder")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          leadingIcon={<MagnifyingGlass size={16} weight="bold" className="text-glaze-subtle" />}
          trailingElement={
            q ? (
              <button
                type="button"
                aria-label={t("messages.clearSearch")}
                onClick={() => {
                  setQ("");
                  onChange({ q: "" }, { replace: true });
                }}
                className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-glaze-subtle hover:bg-glaze-line hover:text-glaze-ink"
              >
                <X size={13} weight="bold" />
              </button>
            ) : undefined
          }
          wrapperClassName="min-w-[200px] flex-1 basis-[240px]"
        />

        <div className="w-[152px] max-sm:flex-1">
          <Select
            ariaLabel={t("messages.filterActionAria")}
            value={filters.action || ALL_VALUE}
            options={actionOptions}
            onValueChange={(v) =>
              onChange({ action: (v === ALL_VALUE ? "" : v) as Filters["action"] })
            }
          />
        </div>

        <div className="w-[152px] max-sm:flex-1">
          <Select
            ariaLabel={t("messages.filterCategoryAria")}
            value={filters.category || ALL_VALUE}
            options={categoryOptions}
            onValueChange={(v) =>
              onChange({ category: (v === ALL_VALUE ? "" : v) as Filters["category"] })
            }
          />
        </div>

        <div className="px-1.5">
          <Checkbox
            checked={filters.escalated}
            onCheckedChange={(checked) => onChange({ escalated: Boolean(checked) })}
            label={t("messages.onlyEscalated")}
          />
        </div>
      </form>
    </search>
  );
}
