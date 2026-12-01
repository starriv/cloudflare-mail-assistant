import * as React from 'react'
import { Select as BaseSelect } from '@base-ui/react/select'
import { CaretUpDown, Check } from '@phosphor-icons/react'
import { cn } from 'cn'
import {
  CONTROL_SOFT,
  CONTROL_WHITE,
  PILL_CONTROL,
  POPUP_SURFACE,
  POPUP_TRANSITION_CLASS,
} from '@/lib/motion'

export interface SelectOption {
  value: string
  label: string
  description?: string
  group?: string
  disabled?: boolean
}

export interface SelectProps {
  options: SelectOption[]
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  placeholder?: string
  disabled?: boolean
  size?: 'sm' | 'md'
  surface?: 'soft' | 'white'
  ariaLabel?: string
  className?: string
}

export function Select({
  options,
  value,
  defaultValue,
  onValueChange,
  placeholder = '请选择',
  disabled = false,
  size = 'md',
  surface = 'soft',
  ariaLabel,
  className,
}: SelectProps) {
  const hasGroups = options.some((o) => o.group)
  const grouped = React.useMemo(() => {
    if (!hasGroups) return null
    const map = new Map<string, SelectOption[]>()
    for (const opt of options) {
      const key = opt.group ?? '其他'
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(opt)
    }
    return Array.from(map.entries())
  }, [options, hasGroups])

  const labelByValue = React.useMemo(() => {
    const m = new Map<string, string>()
    for (const o of options) m.set(o.value, o.label)
    return m
  }, [options])

  return (
    <BaseSelect.Root
      value={value}
      defaultValue={defaultValue}
      disabled={disabled}
      onValueChange={(v) => {
        if (v !== null && onValueChange) onValueChange(v)
      }}
    >
      <BaseSelect.Trigger
        aria-label={ariaLabel}
        className={cn(
          'inline-flex w-full cursor-pointer items-center justify-between gap-2 px-4 text-glaze-ink',
          PILL_CONTROL,
          surface === 'white' ? CONTROL_WHITE : CONTROL_SOFT,
          size === 'sm' ? 'h-9 text-[13px]' : 'h-11 text-[14px]',
          'data-disabled:cursor-not-allowed data-disabled:opacity-45',
          className,
        )}
      >
        <BaseSelect.Value className="truncate font-medium">
          {(val) =>
            val ? (
              labelByValue.get(val) ?? val
            ) : (
              <span className="text-glaze-subtle">{placeholder}</span>
            )
          }
        </BaseSelect.Value>
        <BaseSelect.Icon className="shrink-0 text-glaze-subtle">
          <CaretUpDown size={15} weight="bold" />
        </BaseSelect.Icon>
      </BaseSelect.Trigger>

      <BaseSelect.Portal>
        <BaseSelect.Positioner sideOffset={8} alignItemWithTrigger={false} className="z-50">
          <BaseSelect.Popup
            className={cn(
              POPUP_SURFACE,
              POPUP_TRANSITION_CLASS,
              'min-w-(--anchor-width) overflow-hidden p-1.5',
            )}
          >
            <BaseSelect.List className="max-h-70 overflow-y-auto">
              {grouped
                ? grouped.map(([groupName, groupItems], idx) => (
                    <React.Fragment key={groupName}>
                      {idx > 0 && <div className="my-1 h-px bg-glaze-divider" />}
                      <BaseSelect.Group>
                        <BaseSelect.GroupLabel className="px-3 py-1.5 text-[11px] font-bold tracking-wide text-glaze-subtle uppercase">
                          {groupName}
                        </BaseSelect.GroupLabel>
                        {groupItems.map((opt) => (
                          <SelectOptionItem key={opt.value} option={opt} />
                        ))}
                      </BaseSelect.Group>
                    </React.Fragment>
                  ))
                : options.map((opt) => (
                    <SelectOptionItem key={opt.value} option={opt} />
                  ))}
            </BaseSelect.List>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  )
}

function SelectOptionItem({ option }: { option: SelectOption }) {
  return (
    <BaseSelect.Item
      value={option.value}
      disabled={option.disabled}
      className={cn(
        'flex cursor-pointer items-center justify-between gap-3 rounded-item px-3 py-2 text-[14px] text-glaze-ink select-none outline-none',
        'transition-colors duration-150 ease-[cubic-bezier(0.2,0,0,1)]',
        'data-highlighted:bg-glaze-pill',
        'data-selected:bg-(--glaze-selected-item-bg) data-selected:font-semibold data-selected:text-glaze-active-fg',
        'data-disabled:pointer-events-none data-disabled:opacity-40',
      )}
    >
      <div className="flex min-w-0 flex-col">
        <BaseSelect.ItemText className="truncate">{option.label}</BaseSelect.ItemText>
        {option.description && (
          <span className="truncate text-[12px] font-normal text-glaze-muted">
            {option.description}
          </span>
        )}
      </div>
      <BaseSelect.ItemIndicator className="shrink-0 text-glaze-active-icon">
        <Check size={15} weight="bold" />
      </BaseSelect.ItemIndicator>
    </BaseSelect.Item>
  )
}
