import * as React from 'react'
import { Checkbox as BaseCheckbox } from '@base-ui/react/checkbox'
import { CheckIcon, MinusIcon } from '@phosphor-icons/react'
import { cn } from 'cn'

/** The checkbox itself; compose the text label with an outer `<label>` or Field. Renders the default check icon when children is omitted. */
export function Checkbox({
  className,
  children,
  ...props
}: React.ComponentProps<typeof BaseCheckbox.Root>) {
  return (
    <BaseCheckbox.Root
      data-slot="checkbox"
      className={cn(
        'glaze-hit-area [--glaze-hit-size:32px] relative box-border inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-thumb border-[1.5px] p-0 outline-none',
        'transition-[transform,background-color,border-color,color,box-shadow] duration-150 ease-[cubic-bezier(0.2,0,0,1)] motion-safe:active:[transform:scale(0.97)]',
        'border-glaze-n500 bg-glaze-n0 enabled-hover:border-glaze-n700',
        'enabled-hover:not-focus-visible:ring-4 enabled-hover:not-focus-visible:ring-glaze-n900/10',
        'data-checked:border-glaze-n900 data-checked:bg-glaze-inverse data-checked:text-glaze-on-inverse',
        'data-indeterminate:border-glaze-accent-500 data-indeterminate:bg-glaze-accent-500 data-indeterminate:text-glaze-on-accent',
        'focus-visible:ring-2 focus-visible:ring-glaze-accent-500 focus-visible:ring-offset-2',
        'data-disabled:pointer-events-none data-disabled:opacity-45',
        className,
      )}
      {...props}
    >
      {children ?? <CheckboxIndicator />}
    </BaseCheckbox.Root>
  )
}

/** Check icon. Shows a dash when indeterminate; pass children to use your own icon. */
export function CheckboxIndicator({
  className,
  children,
  ...props
}: React.ComponentProps<typeof BaseCheckbox.Indicator>) {
  return (
    <BaseCheckbox.Indicator
      data-slot="checkbox-indicator"
      className={cn(
        'pointer-events-none absolute inset-0 flex items-center justify-center transition-[opacity,transform] duration-150 ease-[cubic-bezier(0.2,0,0,1)] data-ending-style:[transform:scale(0.65)] data-ending-style:opacity-0 data-starting-style:[transform:scale(0.65)] data-starting-style:opacity-0',
        className,
      )}
      {...props}
    >
      {children ?? (
        <>
          <CheckIcon size={12} weight="bold" className="in-data-indeterminate:hidden" />
          <MinusIcon size={12} weight="bold" className="hidden in-data-indeterminate:block" />
        </>
      )}
    </BaseCheckbox.Indicator>
  )
}
