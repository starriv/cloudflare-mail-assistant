import * as React from 'react'
import { useDirection } from '@base-ui/react/direction-provider'
import { Switch as BaseSwitch } from '@base-ui/react/switch'
import { cn } from 'cn'
import { HUE_PALETTES, type Hue } from '@/lib/tokens'

export interface SwitchProps extends React.ComponentProps<typeof BaseSwitch.Root> {
  /** Background when on */
  hue?: Hue | 'ink'
  /** Track size: sm 40×24px, md 48×28px */
  size?: 'sm' | 'md'
}

const thumbShift = {
  sm: { ltr: 'group-data-checked:translate-x-4', rtl: 'group-data-checked:-translate-x-4' },
  md: { ltr: 'group-data-checked:translate-x-5', rtl: 'group-data-checked:-translate-x-5' },
}

const SwitchSizeContext = React.createContext<'sm' | 'md'>('md')

/** The switch itself; compose the text label with an outer `<label>` or Field. Renders the default SwitchThumb when children is omitted. */
export function Switch({
  hue = 'accent',
  size = 'md',
  className,
  style,
  children,
  ...props
}: SwitchProps) {
  const vars = {
    '--switch-active-bg': hue === 'ink' ? 'var(--glaze-inverse)' : HUE_PALETTES[hue][700],
    '--switch-thumb-on': 'var(--glaze-on-inverse)',
  } as React.CSSProperties

  return (
    <SwitchSizeContext.Provider value={size}>
      <BaseSwitch.Root
        data-slot="switch"
        data-size={size}
        className={cn(
          'glaze-hit-area group relative inline-flex shrink-0 cursor-pointer items-center justify-start rounded-full bg-glaze-n500 p-0.75 outline-none data-checked:bg-(--switch-active-bg)',
          'transition-[background-color,box-shadow] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]',
          'enabled-hover:not-focus-visible:ring-4 enabled-hover:not-focus-visible:ring-glaze-n900/10',
          'focus-visible:ring-2 focus-visible:ring-glaze-accent-500 focus-visible:ring-offset-2',
          'data-disabled:cursor-not-allowed data-disabled:opacity-45',
          size === 'sm' ? 'h-6 w-10' : 'h-7 w-12',
          className,
        )}
        style={
          typeof style === 'function'
            ? (state) => ({ ...vars, ...style(state) })
            : { ...vars, ...style }
        }
        {...props}
      >
        {children ?? <SwitchThumb />}
      </BaseSwitch.Root>
    </SwitchSizeContext.Provider>
  )
}

/** Round thumb inside the switch; its size follows the Switch's `size`. */
export function SwitchThumb({
  className,
  ...props
}: React.ComponentProps<typeof BaseSwitch.Thumb>) {
  const size = React.useContext(SwitchSizeContext)
  const direction = useDirection()
  return (
    <BaseSwitch.Thumb
      data-slot="switch-thumb"
      className={cn(
        'block rounded-full bg-glaze-on-accent shadow-glaze-knob group-data-checked:bg-(--switch-thumb-on)',
        'will-change-[translate] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
        size === 'sm' ? 'size-4.5' : 'size-5.5',
        thumbShift[size][direction],
        className,
      )}
      {...props}
    />
  )
}
