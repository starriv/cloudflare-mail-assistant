import * as React from 'react'
import { Warning } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { IconTile } from '@/components/ui/icon-tile'
import { Tile } from '@/components/ui/tile'
import { TILE_THEMES, type TileTone } from '@/lib/tokens'

export interface AlertBannerCardProps {
  title: string
  description: string
  actionLabel: string
  onAction?: () => void
  icon?: React.ReactNode
  tone?: TileTone
}

export function AlertBannerCard({
  title,
  description,
  actionLabel,
  onAction,
  icon,
  tone = 'coral',
}: AlertBannerCardProps) {
  const theme = TILE_THEMES[tone]
  return (
    <Tile
      size="w"
      tone={tone}
      className="flex-row items-center gap-5 px-7 sm:gap-6"
    >
      <IconTile hue="coral-solid" size="xl" style={{ backgroundColor: theme.accent }}>
        {icon ?? <Warning size={30} />}
      </IconTile>
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="font-glaze-display text-[20px] leading-7 font-extrabold sm:text-[22px]">
          {title}
        </span>
        <span className="text-[14px] leading-5.5" style={{ color: theme.soft }}>
          {description}
        </span>
      </span>
      <Button
        variant="primary"
        onClick={onAction}
        className="shrink-0"
      >
        {actionLabel}
      </Button>
    </Tile>
  )
}
