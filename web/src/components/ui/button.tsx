import * as React from 'react'
import { Button as BaseButton } from '@base-ui/react/button'
import { cn } from 'cn'
import { HUE_PALETTES, type Hue } from '@/lib/tokens'
import { PRESS_CLASS, useIsPopupTrigger } from '@/lib/motion'

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'ghost'
  | 'soft'
  | 'danger'
  | 'dark-surface'
  | 'dark-on-coral'
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon'

export interface ButtonProps
  extends Omit<React.ComponentPropsWithoutRef<typeof BaseButton>, 'className' | 'style'> {
  variant?: ButtonVariant
  size?: ButtonSize
  hue?: Hue
  pressScale?: boolean
  className?: string
  style?: React.CSSProperties
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      variant = 'primary',
      size = 'md',
      hue = 'periwinkle',
      pressScale = true,
      className,
      style,
      disabled,
      ...props
    },
    ref,
  ) {
    const isPopupTrigger = useIsPopupTrigger()
    const enablePressScale = !disabled && pressScale && !isPopupTrigger

    const palette = HUE_PALETTES[hue]
    const softStyle: React.CSSProperties | undefined =
      variant === 'soft'
        ? { backgroundColor: palette[100], color: palette[700], ...style }
        : style

    return (
      <BaseButton
        ref={ref}
        disabled={disabled}
        className={cn(
          'inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full font-semibold whitespace-nowrap select-none outline-none',
          enablePressScale
            ? PRESS_CLASS
            : 'transition-[background-color,color,filter,box-shadow] duration-150 ease-[cubic-bezier(0.2,0,0,1)]',
          'focus-visible:ring-2 focus-visible:ring-glaze-accent focus-visible:ring-offset-2 focus-visible:ring-offset-glaze-card',
          'data-disabled:pointer-events-none data-disabled:opacity-45',
          size === 'sm' && 'h-8 px-3.5 text-[12px]',
          size === 'md' && 'h-11 px-5 text-[14px]',
          size === 'lg' && 'h-12 px-6 text-[15px]',
          size === 'icon' && 'h-10 w-10 p-0',
          variant === 'primary' &&
            'bg-glaze-cta text-glaze-cta-fg hover:bg-glaze-cta-hover data-popup-open:bg-glaze-cta-hover',
          variant === 'secondary' &&
            'bg-glaze-pill text-glaze-ink hover:bg-glaze-line data-popup-open:bg-glaze-line',
          variant === 'ghost' &&
            'bg-transparent text-glaze-label hover:bg-glaze-pill hover:text-glaze-ink data-popup-open:bg-glaze-pill data-popup-open:text-glaze-ink',
          variant === 'soft' &&
            'hover:brightness-[0.96] data-popup-open:brightness-[0.96]',
          variant === 'danger' &&
            'bg-glaze-danger-bg text-glaze-danger-fg hover:bg-glaze-danger-hover data-popup-open:bg-glaze-danger-hover',
          variant === 'dark-surface' &&
            'bg-white/15 text-white hover:bg-white/25 data-popup-open:bg-white/25',
          variant === 'dark-on-coral' &&
            'bg-glaze-cta text-glaze-cta-fg hover:bg-glaze-cta-hover data-popup-open:bg-glaze-cta-hover',
          className,
        )}
        style={softStyle}
        {...props}
      />
    )
  },
)
