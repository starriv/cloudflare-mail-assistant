import { Avatar as BaseAvatar } from '@base-ui/react/avatar'
import { cn } from 'cn'
import { HUE_PALETTES, type Hue } from '@/lib/tokens'

export interface AvatarProps {
  src?: string
  alt?: string
  fallback: string
  hue?: Hue
  size?: 'xs' | 'sm' | 'md' | 'lg'
  ringWidth?: number
  ringColor?: string
  className?: string
}

const AVATAR_SIZES = {
  xs: 'h-6 w-6 text-[10px]',
  sm: 'h-8 w-8 text-[12px]',
  md: 'h-10 w-10 text-[14px]',
  lg: 'h-12 w-12 text-[16px]',
}

export function Avatar({
  src,
  alt = '',
  fallback,
  hue = 'periwinkle',
  size = 'md',
  ringWidth = 0,
  ringColor = 'var(--glaze-n0)',
  className,
}: AvatarProps) {
  const palette = HUE_PALETTES[hue]
  return (
    <BaseAvatar.Root
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-bold select-none',
        AVATAR_SIZES[size],
        className,
      )}
      style={{
        backgroundColor: palette[100],
        color: palette[700],
        boxShadow: ringWidth > 0 ? `0 0 0 ${ringWidth}px ${ringColor}` : undefined,
      }}
    >
      {src && (
        <BaseAvatar.Image
          src={src}
          alt={alt}
          className="h-full w-full object-cover"
        />
      )}
      <BaseAvatar.Fallback className="flex h-full w-full items-center justify-center">
        {fallback}
      </BaseAvatar.Fallback>
    </BaseAvatar.Root>
  )
}
