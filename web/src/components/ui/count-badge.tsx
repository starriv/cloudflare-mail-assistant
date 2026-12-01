import * as React from 'react'
import { cn } from 'cn'
import { HUE_PALETTES, type Hue } from '@/lib/tokens'

export interface CountBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  count: number | string
  hue?: Hue | 'ink' | 'neutral'
}

export function CountBadge({
  count,
  hue = 'coral',
  className,
  style,
  ...props
}: CountBadgeProps) {
  const colors =
    hue === 'ink'
      ? { backgroundColor: 'var(--glaze-cta-bg)', color: 'var(--glaze-cta-fg)' }
      : hue === 'neutral'
        ? { backgroundColor: 'var(--glaze-n50)', color: 'var(--glaze-n700)' }
        : { backgroundColor: HUE_PALETTES[hue][500], color: '#FFFFFF' }

  return (
    <span
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold tabular-nums',
        className,
      )}
      style={{ ...colors, ...style }}
      {...props}
    >
      {count}
    </span>
  )
}
