import * as React from 'react'
import { NumberField as BaseNumberField } from '@base-ui/react/number-field'
import { Minus, Plus } from '@phosphor-icons/react'
import { cn } from 'cn'
import { CONTROL_SOFT, CONTROL_WHITE, PILL_CONTROL, PRESS_CLASS } from '@/lib/motion'

export interface NumberFieldProps
  extends Omit<React.ComponentPropsWithoutRef<typeof BaseNumberField.Root>, 'className'> {
  label?: string
  unit?: string
  surface?: 'soft' | 'white'
  className?: string
}

export function NumberField({
  label,
  unit,
  surface = 'soft',
  className,
  ...props
}: NumberFieldProps) {
  const id = React.useId()
  return (
    <BaseNumberField.Root id={id} className={cn('flex flex-col gap-1.5', className)} {...props}>
      {label && (
        <BaseNumberField.ScrubArea className="cursor-ew-resize select-none">
          <label
            htmlFor={id}
            className="text-[13px] font-semibold text-glaze-ink"
          >
            {label}
          </label>
        </BaseNumberField.ScrubArea>
      )}
      <BaseNumberField.Group
        className={cn(
          'inline-flex h-11 items-center p-1',
          PILL_CONTROL,
          surface === 'white' ? CONTROL_WHITE : CONTROL_SOFT,
        )}
      >
        <BaseNumberField.Decrement
          className={cn(
            'inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-(--glaze-stepper-btn-bg) text-glaze-ink shadow-(--glaze-shadow-subtle) hover:bg-glaze-pill disabled:opacity-40',
            PRESS_CLASS,
          )}
        >
          <Minus size={14} weight="bold" />
        </BaseNumberField.Decrement>
        <div className="flex min-w-0 flex-1 items-center justify-center gap-1 px-2.5">
          <BaseNumberField.Input className="w-full min-w-10 max-w-20 bg-transparent text-center font-glaze-display text-[15px] font-bold text-glaze-ink tabular-nums outline-none" />
          {unit && (
            <span className="shrink-0 text-[12px] font-medium text-glaze-muted">{unit}</span>
          )}
        </div>
        <BaseNumberField.Increment
          className={cn(
            'inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-(--glaze-stepper-btn-bg) text-glaze-ink shadow-(--glaze-shadow-subtle) hover:bg-glaze-pill disabled:opacity-40',
            PRESS_CLASS,
          )}
        >
          <Plus size={14} weight="bold" />
        </BaseNumberField.Increment>
      </BaseNumberField.Group>
    </BaseNumberField.Root>
  )
}
