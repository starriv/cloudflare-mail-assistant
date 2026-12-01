import * as React from 'react'
import { Toast as BaseToast } from '@base-ui/react/toast'
import type {
  ToastManager,
  ToastManagerAddOptions,
  ToastManagerPositionerProps,
  ToastManagerUpdateOptions,
  ToastObject,
} from '@base-ui/react/toast'
import {
  CheckCircle,
  CircleNotch,
  Info,
  Warning,
  WarningCircle,
  X,
} from '@phosphor-icons/react'
import { cn } from 'cn'
import { SEMANTIC_TOKENS, type Status } from '@/lib/tokens'
import { PRESS_CLASS } from '@/lib/motion'

export type ToastPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right'

export type ToastSwipeDirection = 'up' | 'down' | 'left' | 'right'

export type ToastAnchorSide = 'top' | 'bottom' | 'left' | 'right'

export type ToastAnchorAlign = 'start' | 'center' | 'end'

export type ToastStatus = Status | 'loading'

export interface ToastData {
  status?: ToastStatus
  closeOnAction?: boolean
}

export const TOAST_POSITIONS: ToastPosition[] = [
  'top-left',
  'top-center',
  'top-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
]

const DEFAULT_SWIPE: Record<ToastPosition, ToastSwipeDirection[]> = {
  'top-left': ['up', 'left'],
  'top-center': ['up'],
  'top-right': ['up', 'right'],
  'bottom-left': ['down', 'left'],
  'bottom-center': ['down'],
  'bottom-right': ['down', 'right'],
}

type ManagerLike = Pick<ToastManager<ToastData>, 'add' | 'close' | 'update' | 'promise'>

const ToasterContext = React.createContext<Toaster | null>(null)
const AnchoredToastContext = React.createContext<Toaster | null>(null)

interface ViewportRegistryEntry {
  owner: symbol | null
  listeners: Map<symbol, (isOwner: boolean) => void>
}

const managerViewportRegistry = new WeakMap<ToastManager<any>, ViewportRegistryEntry>()
let nextViewportLayer = 60

function useIsViewportOwner(manager?: ToastManager<any>) {
  const tokenRef = React.useRef<symbol | null>(null)
  if (!tokenRef.current) tokenRef.current = Symbol('toast-viewport')
  const [isOwner, setIsOwner] = React.useState(!manager)

  React.useEffect(() => {
    if (!manager) {
      setIsOwner(true)
      return
    }
    const token = tokenRef.current!
    let entry = managerViewportRegistry.get(manager)
    if (!entry) {
      entry = { owner: null, listeners: new Map() }
      managerViewportRegistry.set(manager, entry)
    }
    entry.listeners.set(token, setIsOwner)
    if (entry.owner === null) {
      entry.owner = token
    }
    setIsOwner(entry.owner === token)

    return () => {
      entry!.listeners.delete(token)
      if (entry!.owner === token) {
        const nextEntry = entry!.listeners.entries().next()
        if (!nextEntry.done) {
          const [nextToken, notifyNext] = nextEntry.value
          entry!.owner = nextToken
          notifyNext(true)
        } else {
          entry!.owner = null
          managerViewportRegistry.delete(manager)
        }
      }
    }
  }, [manager])

  return isOwner
}

export interface ToastProviderProps {
  children?: React.ReactNode
  position?: ToastPosition
  limit?: number
  timeout?: number
  swipeDirection?: ToastSwipeDirection | ToastSwipeDirection[]
  toastManager?: Toaster | ToastManager
  className?: string
}

export function ToastProvider({
  children,
  position = 'bottom-right',
  limit = 4,
  timeout = 4200,
  swipeDirection,
  toastManager,
  className,
}: ToastProviderProps) {
  const manager =
    typeof toastManager === 'function' ? toastManager.manager : toastManager
  const isViewportOwner = useIsViewportOwner(manager)
  const sharedToaster = React.useMemo(
    () => (manager ? buildToaster(manager) : null),
    [manager],
  )
  const anchoredToaster = React.useMemo(() => createToaster(), [])

  return (
    <BaseToast.Provider
      limit={limit}
      timeout={timeout}
      toastManager={isViewportOwner ? manager : undefined}
    >
      <ToasterContext.Provider value={sharedToaster}>
        <AnchoredToastContext.Provider value={anchoredToaster}>
          {children}
        </AnchoredToastContext.Provider>
      </ToasterContext.Provider>
      {isViewportOwner && (
        <ToastViewport
          position={position}
          swipeDirection={swipeDirection ?? DEFAULT_SWIPE[position]}
          className={className}
        />
      )}
      <AnchoredToastProvider toastManager={anchoredToaster} />
    </BaseToast.Provider>
  )
}

export interface AnchoredToastProviderProps {
  children?: React.ReactNode
  limit?: number
  timeout?: number
  toastManager?: Toaster | ToastManager
  className?: string
}

export function AnchoredToastProvider({
  children,
  limit = 3,
  timeout = 2600,
  toastManager,
  className,
}: AnchoredToastProviderProps) {
  const fallbackToaster = React.useMemo(() => createToaster(), [])
  const resolvedToaster =
    typeof toastManager === 'function' ? toastManager : fallbackToaster
  const manager =
    typeof toastManager === 'function'
      ? toastManager.manager
      : (toastManager ?? fallbackToaster.manager)

  return (
    <BaseToast.Provider limit={limit} timeout={timeout} toastManager={manager}>
      {children ? (
        <AnchoredToastContext.Provider value={resolvedToaster}>
          {children}
        </AnchoredToastContext.Provider>
      ) : null}
      <AnchoredToastViewport className={className} />
    </BaseToast.Provider>
  )
}

function resolveStatus(toast: ToastObject<ToastData>): ToastStatus {
  if (toast.type === 'loading') return 'loading'
  return toast.data?.status ?? 'info'
}

function resolveBump(toast: ToastObject<ToastData>, status: ToastStatus): 'a' | 'b' | undefined {
  if (!toast.updateKey || toast.updateKey <= 0 || status === 'loading') return undefined
  return toast.updateKey % 2 === 1 ? 'a' : 'b'
}

const STATUS_ICON = {
  normal: CheckCircle,
  warning: Warning,
  error: WarningCircle,
  info: Info,
  disabled: Info,
} as const

function ToastViewport({
  position,
  swipeDirection,
  className,
}: {
  position: ToastPosition
  swipeDirection: ToastSwipeDirection | ToastSwipeDirection[]
  className?: string
}) {
  const { toasts, close } = BaseToast.useToastManager<ToastData>()
  const [layer, setLayer] = React.useState(60)
  const frontKey = toasts[0] ? `${toasts[0].id}:${toasts[0].updateKey ?? 0}` : null
  const prevFrontKeyRef = React.useRef<string | null>(null)

  React.useEffect(() => {
    if (frontKey && frontKey !== prevFrontKeyRef.current) {
      nextViewportLayer += 1
      setLayer(nextViewportLayer)
    }
    prevFrontKeyRef.current = frontKey
  }, [frontKey])

  return (
    <BaseToast.Portal>
      <BaseToast.Viewport
        data-position={position}
        style={{ zIndex: layer }}
        className={cn('glaze-toast-viewport', className)}
      >
        {toasts.map((toast) => {
          const status = resolveStatus(toast)
          const token = SEMANTIC_TOKENS[status === 'loading' ? 'info' : status]
          const Icon = status === 'loading' ? CircleNotch : STATUS_ICON[status]
          const bump = resolveBump(toast, status)
          const { onClick: onActionClick, ...actionProps } = toast.actionProps ?? {}
          const multiline = Boolean(toast.description || toast.actionProps)

          return (
            <BaseToast.Root
              key={toast.id}
              toast={toast}
              swipeDirection={swipeDirection}
              data-status={status}
              data-bump={bump}
              className="glaze-toast-root"
            >
              <BaseToast.Content
                className={cn(
                  'glaze-toast-content flex gap-3',
                  multiline ? 'items-start' : 'items-center',
                )}
              >
                <span
                  className={cn(
                    'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
                    multiline && 'mt-0.5',
                  )}
                  style={{ backgroundColor: token.pillBg, color: token.ink }}
                >
                  <Icon
                    size={17}
                    weight={status === 'loading' ? 'bold' : 'fill'}
                    className={status === 'loading' ? 'animate-spin' : undefined}
                  />
                </span>
                <div className="min-w-0 flex-1">
                  {toast.title && (
                    <BaseToast.Title className="text-[14px] font-bold text-glaze-ink">
                      {toast.title}
                    </BaseToast.Title>
                  )}
                  {toast.description && (
                    <BaseToast.Description className="mt-0.5 text-[12px] leading-relaxed text-glaze-muted">
                      {toast.description}
                    </BaseToast.Description>
                  )}
                  {toast.actionProps && (
                    <BaseToast.Action
                      {...actionProps}
                      onClick={(event) => {
                        onActionClick?.(event)
                        if (toast.data?.closeOnAction !== false) close(toast.id)
                      }}
                      className={cn(
                        'mt-2 inline-flex cursor-pointer items-center rounded-full bg-glaze-pill px-3 py-1 text-[12px] font-semibold text-glaze-ink hover:bg-glaze-line',
                        PRESS_CLASS,
                      )}
                    />
                  )}
                </div>
                <BaseToast.Close
                  aria-label="关闭通知"
                  className={cn(
                    'inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-glaze-subtle hover:bg-glaze-pill hover:text-glaze-ink',
                    PRESS_CLASS,
                  )}
                >
                  <X size={14} weight="bold" />
                </BaseToast.Close>
              </BaseToast.Content>
            </BaseToast.Root>
          )
        })}
      </BaseToast.Viewport>
    </BaseToast.Portal>
  )
}

function AnchoredToastViewport({ className }: { className?: string }) {
  const { toasts, close } = BaseToast.useToastManager<ToastData>()

  return (
    <BaseToast.Portal>
      <BaseToast.Viewport className={cn('glaze-toast-anchored-viewport', className)}>
        {toasts.map((toast) => {
          const status = resolveStatus(toast)
          const token = SEMANTIC_TOKENS[status === 'loading' ? 'info' : status]
          const Icon = status === 'loading' ? CircleNotch : STATUS_ICON[status]
          const bump = resolveBump(toast, status)
          const { onClick: onActionClick, ...actionProps } = toast.actionProps ?? {}
          const sideOffset = toast.positionerProps?.sideOffset ?? 8

          return (
            <BaseToast.Positioner
              key={toast.id}
              toast={toast}
              sideOffset={sideOffset}
              className="glaze-toast-positioner"
            >
              <BaseToast.Root
                toast={toast}
                data-status={status}
                data-bump={bump}
                className="glaze-toast-anchored-root"
              >
                <BaseToast.Content className="glaze-toast-content flex items-center gap-2.5">
                  <span
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
                    style={{ backgroundColor: token.pillBg, color: token.ink }}
                  >
                    <Icon
                      size={14}
                      weight={status === 'loading' ? 'bold' : 'fill'}
                      className={status === 'loading' ? 'animate-spin' : undefined}
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    {toast.title && (
                      <BaseToast.Title className="text-[13px] font-bold leading-snug text-glaze-ink">
                        {toast.title}
                      </BaseToast.Title>
                    )}
                    {toast.description && (
                      <BaseToast.Description className="mt-0.5 text-[11.5px] leading-snug text-glaze-muted">
                        {toast.description}
                      </BaseToast.Description>
                    )}
                  </div>
                  {toast.actionProps && (
                    <BaseToast.Action
                      {...actionProps}
                      onClick={(event) => {
                        onActionClick?.(event)
                        if (toast.data?.closeOnAction !== false) close(toast.id)
                      }}
                      className={cn(
                        'inline-flex shrink-0 cursor-pointer items-center rounded-full bg-glaze-pill px-2.5 py-1 text-[11.5px] font-semibold text-glaze-ink hover:bg-glaze-line',
                        PRESS_CLASS,
                      )}
                    />
                  )}
                </BaseToast.Content>
              </BaseToast.Root>
            </BaseToast.Positioner>
          )
        })}
      </BaseToast.Viewport>
    </BaseToast.Portal>
  )
}

export interface NotifyOptions {
  title: React.ReactNode
  description?: React.ReactNode
  status?: ToastStatus
  id?: string
  timeout?: number
  priority?: 'low' | 'high'
  actionLabel?: React.ReactNode
  onAction?: () => void
  closeOnAction?: boolean
  onClose?: () => void
  onRemove?: () => void
  anchor?: Element | null
  side?: ToastAnchorSide
  align?: ToastAnchorAlign
  sideOffset?: number
  positionerProps?: ToastManagerPositionerProps
}

export type ToastUpdateOptions = Partial<Omit<NotifyOptions, 'id'>>

type ToastPromiseStage<Arg> =
  | string
  | ToastUpdateOptions
  | ((value: Arg) => string | ToastUpdateOptions)

export interface ToastPromiseOptions<Value> {
  loading: string | ToastUpdateOptions
  success: ToastPromiseStage<Value>
  error: ToastPromiseStage<unknown>
}

export interface Toaster {
  (options: NotifyOptions): string
  notify: (options: NotifyOptions) => string
  update: (id: string, options: ToastUpdateOptions) => void
  close: (id?: string) => void
  promise: <Value>(promise: Promise<Value>, options: ToastPromiseOptions<Value>) => Promise<Value>
  manager?: ToastManager<ToastData>
}

function toManagerOptions(
  opts: ToastUpdateOptions,
  prev?: ToastData,
): ToastManagerUpdateOptions<ToastData> {
  const out: ToastManagerUpdateOptions<ToastData> = {}
  if ('title' in opts) out.title = opts.title
  if ('description' in opts) out.description = opts.description
  if (opts.timeout !== undefined) out.timeout = opts.timeout
  if (opts.priority !== undefined) out.priority = opts.priority
  if (opts.onClose) out.onClose = opts.onClose
  if (opts.onRemove) out.onRemove = opts.onRemove
  if (opts.status !== undefined) out.type = opts.status
  if (opts.status !== undefined || opts.closeOnAction !== undefined) {
    out.data = {
      status: opts.status ?? prev?.status,
      closeOnAction: opts.closeOnAction ?? prev?.closeOnAction,
    }
  }
  if ('actionLabel' in opts || 'onAction' in opts) {
    out.actionProps = opts.actionLabel
      ? { children: opts.actionLabel, onClick: () => opts.onAction?.() }
      : undefined
  }
  if (
    opts.positionerProps !== undefined ||
    opts.anchor !== undefined ||
    opts.side !== undefined ||
    opts.align !== undefined ||
    opts.sideOffset !== undefined
  ) {
    out.positionerProps = {
      ...opts.positionerProps,
      ...(opts.anchor !== undefined ? { anchor: opts.anchor } : {}),
      ...(opts.side !== undefined ? { side: opts.side } : {}),
      ...(opts.align !== undefined ? { align: opts.align } : {}),
      ...(opts.sideOffset !== undefined ? { sideOffset: opts.sideOffset } : {}),
    }
  }
  return out
}

function resolveStage<Arg>(
  stage: ToastPromiseStage<Arg>,
  value: Arg,
  status: ToastStatus,
): ToastManagerUpdateOptions<ToastData> {
  const resolved = typeof stage === 'function' ? stage(value) : stage
  const opts = typeof resolved === 'string' ? { title: resolved } : resolved
  return toManagerOptions({ status, ...opts })
}

function buildToaster(manager: ManagerLike): Toaster {
  const notify = ({ id, ...opts }: NotifyOptions) =>
    manager.add({
      id,
      ...toManagerOptions({ status: 'info', ...opts }),
    } as ToastManagerAddOptions<ToastData>)

  return Object.assign(notify, {
    notify,
    update: (id: string, opts: ToastUpdateOptions) =>
      manager.update(id, (prev) => toManagerOptions(opts, prev.data)),
    close: (id?: string) => manager.close(id),
    promise: <Value,>(promise: Promise<Value>, options: ToastPromiseOptions<Value>) =>
      manager.promise<Value, ToastData>(promise, {
        loading: resolveStage(options.loading, undefined, 'loading'),
        success: (result) => resolveStage(options.success, result, 'normal'),
        error: (error) => resolveStage(options.error, error, 'error'),
      }),
  })
}

export function createToaster(): Toaster & { manager: ToastManager<ToastData> } {
  const manager = BaseToast.createToastManager<ToastData>()
  return Object.assign(buildToaster(manager), { manager })
}

export function useToast(): Toaster {
  const sharedToaster = React.useContext(ToasterContext)
  const { add, close, update, promise } = BaseToast.useToastManager<ToastData>()
  const localToaster = React.useMemo(
    () => buildToaster({ add, close, update, promise }),
    [add, close, update, promise],
  )
  return sharedToaster ?? localToaster
}

export function useAnchoredToast(): Toaster {
  const anchored = React.useContext(AnchoredToastContext)
  if (!anchored) {
    throw new Error('useAnchoredToast must be used within ToastProvider or AnchoredToastProvider')
  }
  return anchored
}
