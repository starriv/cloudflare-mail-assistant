import * as React from 'react'
import { cn } from 'cn'
import { BOX_CONTROL, CONTROL_SOFT, CONTROL_WHITE } from '@/lib/motion'

export interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  surface?: 'soft' | 'white'
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  function Textarea({ surface = 'soft', className, ...props }, ref) {
    return (
      <textarea
        ref={ref}
        className={cn(
          'min-h-24 w-full resize-y px-4 py-3 text-[14px] text-glaze-ink placeholder:text-glaze-subtle',
          BOX_CONTROL,
          surface === 'white' ? CONTROL_WHITE : CONTROL_SOFT,
          'disabled:cursor-not-allowed disabled:opacity-50',
          className,
        )}
        {...props}
      />
    )
  },
)
