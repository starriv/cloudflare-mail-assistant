import * as React from 'react'
import { cn } from 'cn'
import { HUE_PALETTES, type Hue } from '@/lib/tokens'
import { useTileTheme } from '@/components/ui/tile'

export interface IconTileProps extends React.HTMLAttributes<HTMLDivElement> {
  hue?: Hue | 'neutral' | 'dark' | 'dark-glass' | 'coral-solid'
  size?: 'sm' | 'md' | 'lg' | 'xl'
  radius?: 'icon' | 'app' | 'full'
  badge?: number
  badgeRingColor?: string
}

export function IconTile({
  hue = 'sky',
  size = 'md',
  radius = 'app',
  badge,
  badgeRingColor = 'var(--glaze-n0)',
  className,
  style,
  children,
  ...props
}: IconTileProps) {
  const tileTheme = useTileTheme()

  const colors =
    hue === 'neutral'
      ? tileTheme.dark
        ? { backgroundColor: 'rgba(255,255,255,0.16)', color: '#FFFFFF' }
        : {
            backgroundColor: tileTheme.id === 'white' ? 'var(--glaze-n50)' : 'rgba(255,255,255,0.22)',
            color: tileTheme.ink,
          }
      : hue === 'dark' || hue === 'dark-glass'
        ? { backgroundColor: 'rgba(255,255,255,0.16)', color: '#FFFFFF' }
        : hue === 'coral-solid'
          ? { backgroundColor: HUE_PALETTES.coral[500], color: '#FFFFFF' }
          : {
              backgroundColor:
                tileTheme.id === hue
                  ? 'rgba(255,255,255,0.22)'
                  : HUE_PALETTES[hue][100],
              color: HUE_PALETTES[hue][700],
            }

  return (
    <div
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center',
        size === 'sm' && 'h-8 w-8 text-[15px]',
        size === 'md' && 'h-10 w-10 text-[18px]',
        size === 'lg' && 'h-12 w-12 text-[20px]',
        size === 'xl' && 'h-14 w-14 text-[24px]',
        radius === 'icon' && 'rounded-icon',
        radius === 'app' && 'rounded-control',
        radius === 'full' && 'rounded-full',
        className,
      )}
      style={{ ...colors, ...style }}
      {...props}
    >
      {children}
      {badge !== undefined && badge > 0 && (
        <span
          className="absolute -top-1.5 -right-1.5 inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-(--glaze-coral-500) px-1 text-[10px] font-bold text-white tabular-nums"
          style={{ boxShadow: `0 0 0 2px ${badgeRingColor}` }}
        >
          {badge}
        </span>
      )}
    </div>
  )
}
