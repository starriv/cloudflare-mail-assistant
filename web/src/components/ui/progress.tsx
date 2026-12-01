import { Progress as BaseProgress } from '@base-ui/react/progress'
import { cn } from 'cn'
import { HUE_PALETTES, type Hue } from '@/lib/tokens'

export interface ProgressProps {
  value: number | null
  max?: number
  hue?: Hue | 'ink'
  variant?: 'linear' | 'ring'
  height?: 'sm' | 'md' | 'lg'
  size?: number
  strokeWidth?: number
  label?: string
  showValue?: boolean
  trackColor?: string
  barColor?: string
  className?: string
}

export function Progress({
  value,
  max = 100,
  hue = 'periwinkle',
  variant = 'linear',
  height = 'md',
  size = 64,
  strokeWidth = 7,
  label,
  showValue = false,
  trackColor,
  barColor,
  className,
}: ProgressProps) {
  const accent =
    barColor ?? (hue === 'ink' ? 'var(--glaze-cta-bg)' : HUE_PALETTES[hue][500])
  const pct = value === null ? 0 : Math.min(100, Math.max(0, (value / max) * 100))

  if (variant === 'ring') {
    const r = (size - strokeWidth) / 2
    const circ = 2 * Math.PI * r
    const offset = circ - (pct / 100) * circ

    return (
      <BaseProgress.Root
        value={value}
        max={max}
        className={cn('relative inline-flex items-center justify-center', className)}
        style={{ width: size, height: size }}
      >
        <svg width={size} height={size} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={trackColor ?? 'rgba(27,31,39,0.1)'}
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={accent}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={offset}
            className="transition-[stroke-dashoffset] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
          />
        </svg>
        {showValue && (
          <BaseProgress.Value
            className={cn(
              'absolute font-glaze-display font-extrabold tabular-nums',
              size >= 84 ? 'text-[16px]' : 'text-[13px]',
            )}
          >
            {() => `${Math.round(pct)}%`}
          </BaseProgress.Value>
        )}
      </BaseProgress.Root>
    )
  }

  return (
    <BaseProgress.Root
      value={value}
      max={max}
      className={cn('flex w-full flex-col gap-1.5', className)}
    >
      {(label || showValue) && (
        <div className="flex items-center justify-between text-[13px]">
          {label ? (
            <BaseProgress.Label className="font-semibold text-glaze-ink">
              {label}
            </BaseProgress.Label>
          ) : (
            <span />
          )}
          {showValue && (
            <BaseProgress.Value className="font-glaze-display font-bold text-glaze-ink tabular-nums">
              {() => (value === null ? '进行中' : `${Math.round(pct)}%`)}
            </BaseProgress.Value>
          )}
        </div>
      )}
      <BaseProgress.Track
        className={cn(
          'w-full overflow-hidden rounded-full',
          height === 'sm' && 'h-1.5',
          height === 'md' && 'h-2.5',
          height === 'lg' && 'h-3.5',
        )}
        style={{ backgroundColor: trackColor ?? 'var(--glaze-tile-white-track)' }}
      >
        <BaseProgress.Indicator
          className="h-full rounded-full transition-[width] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ backgroundColor: accent }}
        />
      </BaseProgress.Track>
    </BaseProgress.Root>
  )
}

export function SegmentedProgress({
  segments,
  height = 10,
  gap = 4,
  className,
}: {
  segments: { value?: number; percent?: number; color: string; label?: string }[]
  height?: number | 'sm' | 'md' | 'lg'
  gap?: number
  className?: string
}) {
  const total = segments.reduce((sum, s) => sum + (s.percent ?? s.value ?? 0), 0) || 100
  const px = height === 'sm' ? 6 : height === 'md' ? 10 : height === 'lg' ? 14 : height
  return (
    <div
      className={cn('flex w-full overflow-hidden rounded-full', className)}
      style={{ height: px, gap }}
    >
      {segments.map((seg, i) => {
        const w = ((seg.percent ?? seg.value ?? 0) / total) * 100
        return (
          <div
            key={i}
            title={seg.label}
            className="h-full rounded-full transition-[width] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{ width: `${w}%`, backgroundColor: seg.color }}
          />
        )
      })}
    </div>
  )
}
