import { type ComponentProps, type ReactNode, useId } from "react";
import { Checkbox as Check } from "./ui/checkbox";
import { Select as Root, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";

export interface SelectOption {
  value: string;
  label: string;
}
export function Select({
  options,
  value,
  onValueChange,
  size,
  surface,
  "aria-label": label,
}: {
  options: SelectOption[];
  value: string;
  onValueChange: (v: string) => void;
  size?: "sm" | "md";
  surface?: "soft" | "white";
  "aria-label": string;
}) {
  return (
    <Root
      items={options}
      value={value}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next);
      }}
    >
      <SelectTrigger
        aria-label={label}
        size={size}
        surface={surface}
        className="min-w-0 max-sm:px-2.5"
      >
        <SelectValue className="truncate" />
      </SelectTrigger>
      <SelectContent className="max-w-[calc(100vw-24px)]">
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Root>
  );
}
export function Checkbox({
  label,
  description,
  ...props
}: ComponentProps<typeof Check> & { label: ReactNode; description?: ReactNode }) {
  const id = useId();
  return (
    <label
      htmlFor={`${id}-check`}
      className="-mx-1 flex min-h-8 cursor-pointer items-start gap-2.5 rounded-item px-1 py-1.5 text-sm font-medium text-glaze-n900 transition-colors has-data-disabled:cursor-default not-has-data-disabled:hover:bg-glaze-n900/5"
    >
      <Check
        id={`${id}-check`}
        aria-labelledby={id}
        aria-describedby={description ? `${id}-desc` : undefined}
        {...props}
      />
      <span>
        <span id={id}>{label}</span>
        {description && (
          <span id={`${id}-desc`} className="mt-1 block text-xs font-normal text-glaze-n600">
            {description}
          </span>
        )}
      </span>
    </label>
  );
}
