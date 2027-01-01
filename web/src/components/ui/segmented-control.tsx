import * as React from 'react'
import { Tabs as BaseTabs } from '@base-ui/react/tabs'
import { cn } from 'cn'

export type SegmentedControlChangeEventDetails = BaseTabs.Root.ChangeEventDetails

export interface SegmentedControlProps<T extends string = string>
  extends Omit<React.ComponentProps<typeof BaseTabs.List>, 'defaultValue' | 'className'> {
  /** Option data; or write SegmentedControlItem directly as children */
  options?: SegmentedOption<T>[]
  /** Selected option (controlled) */
  value?: T
  /** Initially selected option (uncontrolled) */
  defaultValue?: T
  /** Called with the value of the option the user picks */
  onValueChange?: (value: T, eventDetails: SegmentedControlChangeEventDetails) => void
  /** Item height: sm 28px, md 32px */
  size?: 'sm' | 'md'
  /** On a dark background */
  dark?: boolean
  /** Goes on the pill track; change width, background and corner radius here */
  className?: string
}

export interface SegmentedOption<T extends string = string> {
  value: T
  label: React.ReactNode
  icon?: React.ReactNode
  badge?: React.ReactNode
}

const SegmentedControlContext = React.createContext<{ size: 'sm' | 'md'; dark: boolean }>({
  size: 'md',
  dark: false,
})

/**
 * Segmented control. `options` generates the items, or write SegmentedControlItem in children.
 * The raised pill under the selected item is rendered automatically (`data-slot="segmented-control-indicator"`).
 */
export function SegmentedControl<T extends string = string>({
  options,
  value,
  defaultValue,
  onValueChange,
  size = 'md',
  dark = false,
  className,
  children,
  ...props
}: SegmentedControlProps<T>) {
  const context = React.useMemo(() => ({ size, dark }), [size, dark])
  return (
    <SegmentedControlContext.Provider value={context}>
      <BaseTabs.Root
        data-slot="segmented-control-root"
        className="contents"
        value={value}
        defaultValue={defaultValue}
        onValueChange={onValueChange}
      >
        <BaseTabs.List
          data-slot="segmented-control"
          data-size={size}
          className={cn(
            'relative isolate inline-flex w-fit max-w-full flex-wrap items-center gap-y-1 rounded-tile p-1',
            dark ? 'glaze-on-dark bg-glaze-n0/12' : 'bg-glaze-n50',
            className,
          )}
          {...props}
        >
          {options?.map((option) => (
            <SegmentedControlItem key={option.value} value={option.value}>
              {option.icon}
              <span>{option.label}</span>
              {option.badge !== undefined && (
                <SegmentedControlBadge>{option.badge}</SegmentedControlBadge>
              )}
            </SegmentedControlItem>
          ))}
          {children}
          <SegmentedControlIndicator />
        </BaseTabs.List>
      </BaseTabs.Root>
    </SegmentedControlContext.Provider>
  )
}

export function SegmentedControlItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof BaseTabs.Tab>) {
  const { size, dark } = React.useContext(SegmentedControlContext)
  return (
    <BaseTabs.Tab
      data-slot="segmented-control-item"
      className={cn(
        'relative z-10 inline-flex grow cursor-pointer items-center justify-center gap-1.5 rounded-full font-medium whitespace-nowrap select-none glaze-focus',
        'transition-colors duration-150 data-disabled:cursor-not-allowed data-disabled:opacity-45',
        // Inset the highlight without moving the label or the selected pill.
        'before:absolute before:inset-x-0.5 before:inset-y-px before:-z-10 before:rounded-full motion-safe:before:transition-colors',
        size === 'sm' ? 'h-7 px-3 text-xs' : 'h-8 px-4 text-sm',
        dark
          ? 'text-glaze-n0/75 not-data-active:enabled-hover:text-glaze-n0 not-data-active:enabled-hover:before:bg-glaze-n0/12 data-active:text-glaze-n900'
          : 'text-glaze-n700 enabled-hover:text-glaze-n900 not-data-active:enabled-hover:before:bg-glaze-n100 data-active:text-glaze-n900',
        className,
      )}
      {...props}
    >
      {typeof children === 'string' ? <bdi>{children}</bdi> : children}
    </BaseTabs.Tab>
  )
}

/** Count on the right of the option */
export function SegmentedControlBadge({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="segmented-control-badge"
      className={cn(
        'rounded-full bg-glaze-n50 px-1.5 py-0.5 text-xs font-medium text-glaze-n700',
        className,
      )}
      {...props}
    />
  )
}

function SegmentedControlIndicator() {
  return (
    <BaseTabs.Indicator
      data-slot="segmented-control-indicator"
      className={cn(
        'pointer-events-none absolute top-0 left-0 z-0 rounded-full bg-glaze-raised shadow-glaze-subtle',
        'h-(--active-tab-height) w-(--active-tab-width)',
        '[transform:translate3d(var(--active-tab-left),var(--active-tab-top),0)]',
        'will-change-[transform,width] transition-[transform,width,height] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
      )}
    />
  )
}
