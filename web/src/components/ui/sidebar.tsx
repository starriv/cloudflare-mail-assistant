import * as React from 'react'
import { useDirection } from '@base-ui/react/direction-provider'
import { Collapsible as BaseCollapsible } from '@base-ui/react/collapsible'
import { Drawer as BaseDrawer } from '@base-ui/react/drawer'
import { mergeProps } from '@base-ui/react/merge-props'
import { useRender } from '@base-ui/react/use-render'
import { CaretDownIcon, ListIcon, SidebarSimpleIcon } from '@phosphor-icons/react'
import { cn } from 'cn'
import { Button, type ButtonProps } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  createChangeEventDetails,
  createPressEventDetails,
  useControllableState,
  type ChangeEventDetails,
} from '@/lib/controllable'
import { PRESS_CLASS } from '@/lib/motion'

/** `trigger-press` from SidebarTrigger and SidebarRail, `keyboard` from the shortcut, `none` from code */
export type SidebarOpenChangeEventDetails =
  | ChangeEventDetails<'trigger-press' | 'keyboard' | 'none'>
  | BaseDrawer.Root.ChangeEventDetails

export interface SidebarProviderProps extends React.ComponentProps<'div'> {
  /** Initial expanded state when uncontrolled */
  defaultOpen?: boolean
  /** Whether it is expanded on desktop */
  open?: boolean
  /** Called when the desktop sidebar is about to expand or collapse */
  onOpenChange?: (open: boolean, eventDetails: SidebarOpenChangeEventDetails) => void
  /** Whether the mobile drawer is open */
  openMobile?: boolean
  /** Called when the mobile drawer is about to open or close */
  onOpenMobileChange?: (open: boolean, eventDetails: SidebarOpenChangeEventDetails) => void
  /** Appearance, shared by Sidebar and SidebarInset */
  variant?: SidebarVariant
  /** Shortcut letter paired with ⌘ or Ctrl. Disabled when false or when contained is enabled */
  shortcut?: string | false
  /** Placed in a bounded container (e.g. a docs preview) instead of filling the viewport */
  contained?: boolean
}

export type SidebarState = 'expanded' | 'collapsed'
export type SidebarVariant = 'floating' | 'sidebar' | 'inset'
export type SidebarCollapsible = 'icon' | 'offcanvas' | 'none'
export type SidebarSide = 'left' | 'right'

const MOBILE_MEDIA_QUERY = '(max-width: 1023px)'

type SetSidebarOpen = (
  open: boolean | ((prev: boolean) => boolean),
  eventDetails?: SidebarOpenChangeEventDetails,
) => void

export interface SidebarContextValue {
  /** Expands or collapses on desktop */
  state: SidebarState
  open: boolean
  setOpen: SetSidebarOpen
  openMobile: boolean
  setOpenMobile: SetSidebarOpen
  /** Viewport narrower than 1024px */
  isMobile: boolean
  contained: boolean
  variant: SidebarVariant
  /** Toggles expansion on desktop, the drawer on mobile. Works as an `onClick` handler */
  toggleSidebar: (event?: Event | React.SyntheticEvent) => void
}

const SidebarContext = React.createContext<SidebarContextValue | null>(null)

/** true inside the submenu that pops out when the sidebar is collapsed; menu buttons inside use the expanded style. */
const SidebarFlyoutContext = React.createContext(false)

export function useSidebar(): SidebarContextValue {
  const ctx = React.useContext(SidebarContext)
  if (!ctx) {
    throw new Error('useSidebar must be used within a <SidebarProvider>.')
  }
  return ctx
}

/** Whether the current position renders as an icon rail (collapsed on desktop and not inside a popout submenu). */
function useIconRail() {
  const { state, isMobile } = useSidebar()
  const inFlyout = React.useContext(SidebarFlyoutContext)
  return !inFlyout && !isMobile && state === 'collapsed'
}

// ============================================================================
// SidebarProvider
// ============================================================================

/**
 * Sidebar state and outer layout. Change widths with CSS variables: `--sidebar-width` (default 280px),
 * `--sidebar-width-icon` (76px), `--sidebar-width-mobile` (300px),
 * e.g. `className="[--sidebar-width:240px]"`.
 */
export function SidebarProvider({
  defaultOpen = true,
  open: openProp,
  onOpenChange,
  openMobile: openMobileProp,
  onOpenMobileChange,
  variant = 'floating',
  shortcut = 'b',
  contained = false,
  className,
  children,
  ...props
}: SidebarProviderProps) {
  const [isMobile, setIsMobile] = React.useState(
    () => !contained && typeof window !== 'undefined' && window.matchMedia(MOBILE_MEDIA_QUERY).matches,
  )
  const [open, changeOpen] = useControllableState(openProp, defaultOpen, onOpenChange)
  const [openMobile, changeOpenMobile] = useControllableState(openMobileProp, false, onOpenMobileChange)

  React.useEffect(() => {
    if (contained || typeof window === 'undefined') return
    const mql = window.matchMedia(MOBILE_MEDIA_QUERY)
    const update = () => setIsMobile(mql.matches)
    update()
    mql.addEventListener('change', update)
    return () => mql.removeEventListener('change', update)
  }, [contained])

  const setOpen = React.useCallback<SetSidebarOpen>(
    (next, eventDetails = createChangeEventDetails('none')) => {
      changeOpen(typeof next === 'function' ? next(open) : next, eventDetails)
    },
    [open, changeOpen],
  )

  const setOpenMobile = React.useCallback<SetSidebarOpen>(
    (next, eventDetails = createChangeEventDetails('none')) => {
      changeOpenMobile(typeof next === 'function' ? next(openMobile) : next, eventDetails)
    },
    [openMobile, changeOpenMobile],
  )

  const toggleSidebar = React.useCallback<SidebarContextValue['toggleSidebar']>(
    (event) => {
      const set = isMobile ? setOpenMobile : setOpen
      set((prev) => !prev, createPressEventDetails(event))
    },
    [isMobile, setOpen, setOpenMobile],
  )

  // ⌘B / Ctrl+B; off when contained so multiple examples on one page don't trigger each other
  React.useEffect(() => {
    if (contained || !shortcut) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.defaultPrevented || e.isComposing || e.altKey || e.shiftKey ||
        (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable], [role="dialog"], [role="alertdialog"]'))) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === shortcut.toLowerCase()) {
        e.preventDefault()
        toggleSidebar(e)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [contained, shortcut, toggleSidebar])

  const state: SidebarState = open ? 'expanded' : 'collapsed'

  const contextValue = React.useMemo<SidebarContextValue>(
    () => ({
      state,
      open,
      setOpen,
      openMobile,
      setOpenMobile,
      isMobile,
      contained,
      variant,
      toggleSidebar,
    }),
    [state, open, setOpen, openMobile, setOpenMobile, isMobile, contained, variant, toggleSidebar],
  )

  return (
    <SidebarContext.Provider value={contextValue}>
      <div
        data-slot="sidebar-wrapper"
        data-variant={variant}
        data-state={state}
        className={cn(
          'group/sidebar-wrapper flex w-full bg-glaze-canvas text-glaze-n900',
          contained ? 'h-full overflow-hidden rounded-tile' : 'min-h-screen',
          variant === 'floating' && (contained ? 'gap-3 p-3' : 'gap-4 p-3 sm:p-4'),
          variant === 'inset' && (contained ? 'gap-2 p-2.5' : 'gap-3 p-3 sm:p-4'),
          className,
        )}
        {...props}
      >
        {children}
      </div>
    </SidebarContext.Provider>
  )
}

// ============================================================================
// Sidebar (side rail on desktop / drawer on mobile)
// ============================================================================

export interface SidebarProps extends React.ComponentProps<'aside'> {
  /** Docking side */
  side?: SidebarSide
  /** Appearance; follows SidebarProvider when omitted */
  variant?: SidebarVariant
  /** Desktop collapse mode: icon collapses to an icon rail, offcanvas hides it completely, none doesn't collapse */
  collapsible?: SidebarCollapsible
}

export function Sidebar({
  side = 'left',
  variant: variantProp,
  collapsible = 'icon',
  className,
  children,
  ...props
}: SidebarProps) {
  const { isMobile, state, openMobile, setOpenMobile, contained, variant: ctxVariant } =
    useSidebar()
  const direction = useDirection()
  const variant = variantProp ?? ctxVariant

  const isCollapsed = collapsible !== 'none' && state === 'collapsed'
  const isOffcanvasCollapsed = collapsible === 'offcanvas' && state === 'collapsed'

  if (isMobile && !contained) {
    return (
      <BaseDrawer.Root open={openMobile} onOpenChange={setOpenMobile} swipeDirection={side}>
        <BaseDrawer.Portal dir={direction}>
          <BaseDrawer.Backdrop className="glaze-drawer-backdrop fixed inset-0 z-50 bg-glaze-scrim" />
          <BaseDrawer.Viewport className="fixed inset-0 z-50 flex">
            <BaseDrawer.Popup
              data-slot="sidebar"
              data-mobile="true"
              data-side={side}
              className={cn(
                'fixed top-3 bottom-3 flex w-[min(var(--sidebar-width-mobile,300px),calc(100vw-24px))] flex-col overflow-hidden rounded-tile bg-glaze-n0 shadow-glaze-modal outline-none',
                side === 'left' ? 'left-3' : 'right-3',
                className,
              )}
              {...(props as React.ComponentProps<typeof BaseDrawer.Popup>)}
            >
              <BaseDrawer.Title className="sr-only">{props['aria-label'] ?? 'Sidebar'}</BaseDrawer.Title>
              <div data-slot="sidebar-inner" className="flex min-h-0 flex-1 flex-col overflow-hidden">
                {children}
              </div>
            </BaseDrawer.Popup>
          </BaseDrawer.Viewport>
        </BaseDrawer.Portal>
      </BaseDrawer.Root>
    )
  }

  return (
    <aside
      data-slot="sidebar"
      data-state={collapsible === 'none' ? 'expanded' : state}
      data-collapsible={isCollapsed ? collapsible : ''}
      data-variant={variant}
      data-side={side}
      className={cn(
        'group/sidebar relative shrink-0 flex-col overflow-hidden transition-[width,opacity,margin] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
        isOffcanvasCollapsed
          ? 'w-0'
          : isCollapsed && collapsible === 'icon'
            ? 'w-[var(--sidebar-width-icon,76px)]'
            : 'w-[var(--sidebar-width,280px)]',
        contained ? 'flex h-full' : 'hidden lg:flex',
        !contained &&
          (variant === 'floating' || variant === 'inset'
            ? 'sticky top-4 h-[calc(100vh-32px)]'
            : 'sticky top-0 h-screen'),
        variant === 'floating' && 'rounded-tile bg-glaze-n0',
        variant === 'sidebar' && 'bg-glaze-n0',
        variant === 'inset' && 'bg-transparent',
        side === 'right' && 'order-last',
        isOffcanvasCollapsed &&
          cn(
            'pointer-events-none opacity-0',
            variant === 'floating' && (contained ? '-me-3' : '-me-4'),
            variant === 'inset' && (contained ? '-me-2' : '-me-3'),
          ),
        className,
      )}
      {...props}
    >
      {children}
    </aside>
  )
}

/** Main content area beside Sidebar. */
export function SidebarInset({ className, ...props }: React.ComponentProps<'div'>) {
  const { variant, contained } = useSidebar()
  return (
    <div
      data-slot="sidebar-inset"
      className={cn(
        'relative flex min-w-0 flex-1 flex-col',
        variant === 'floating' && 'gap-4',
        variant === 'sidebar' && 'bg-glaze-canvas',
        variant === 'inset' &&
          cn(
            'overflow-hidden rounded-tile bg-glaze-n0',
            contained ? 'h-full' : 'min-h-[calc(100vh-32px)]',
          ),
        className,
      )}
      {...props}
    />
  )
}

// ============================================================================
// SidebarTrigger / SidebarRail
// ============================================================================

/** Button that toggles the sidebar. children can replace the default icon. */
export function SidebarTrigger({
  variant,
  size = 'icon',
  className,
  children,
  ...props
}: ButtonProps) {
  const { isMobile, state, toggleSidebar } = useSidebar()
  const isCollapsed = state === 'collapsed'
  const label = props['aria-label'] ?? (isMobile ? 'Open menu' : isCollapsed ? 'Expand sidebar' : 'Collapse sidebar')

  const button = (
    <Button
      type="button"
      data-slot="sidebar-trigger"
      variant={variant ?? (isMobile ? 'secondary' : 'ghost')}
      size={size}
      aria-label={label}
      className={cn('h-9.5 w-9.5', className)}
      {...mergeProps<typeof Button>({ onClick: toggleSidebar }, props)}
    >
      {children ??
        (isMobile ? (
          <ListIcon size={18} weight="bold" />
        ) : (
          <SidebarSimpleIcon size={18} weight={isCollapsed ? 'fill' : 'duotone'} />
        ))}
    </Button>
  )

  if (isMobile) return button

  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  )
}

/** Thin strip along the sidebar edge; click to toggle expansion. */
export function SidebarRail({ className, ...props }: React.ComponentProps<'button'>) {
  const { toggleSidebar, state } = useSidebar()
  return (
    <button
      type="button"
      data-slot="sidebar-rail"
      aria-label={state === 'collapsed' ? 'Expand sidebar' : 'Collapse sidebar'}
      title={state === 'collapsed' ? 'Expand sidebar' : 'Collapse sidebar'}
      tabIndex={-1}
      className={cn(
        'group/rail absolute inset-y-4 end-0 z-20 hidden w-3 cursor-ew-resize items-center justify-center outline-none lg:flex',
        'group-data-[side=right]/sidebar:end-auto group-data-[side=right]/sidebar:start-0',
        className,
      )}
      {...mergeProps<'button'>({ onClick: toggleSidebar }, props)}
    >
      <span className="h-12 w-1 rounded-full bg-transparent transition-colors duration-150 group-hover/rail:bg-glaze-n300" />
    </button>
  )
}

// ============================================================================
// Structure: Header / Content / Footer / Separator
// ============================================================================

export function SidebarHeader({ className, ...props }: React.ComponentProps<'div'>) {
  const iconRail = useIconRail()
  return (
    <div
      data-slot="sidebar-header"
      className={cn(
        'flex shrink-0 flex-col gap-2',
        iconRail ? 'px-2 pt-3 pb-2' : 'px-3 pt-3.5 pb-2',
        className,
      )}
      {...props}
    />
  )
}

export function SidebarFooter({ className, ...props }: React.ComponentProps<'div'>) {
  const iconRail = useIconRail()
  return (
    <div
      data-slot="sidebar-footer"
      className={cn(
        'flex shrink-0 flex-col gap-2 border-t border-glaze-n50',
        iconRail ? 'p-2' : 'p-3',
        className,
      )}
      {...props}
    />
  )
}

/** Scrollable navigation area. */
export function SidebarContent({ className, ...props }: React.ComponentProps<'nav'>) {
  const iconRail = useIconRail()
  return (
    <nav
      data-slot="sidebar-content"
      aria-label="Sidebar navigation"
      className={cn(
        'flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pb-3',
        iconRail ? 'px-2' : 'px-2.5',
        className,
      )}
      {...props}
    />
  )
}

export function SidebarSeparator({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      role="separator"
      data-slot="sidebar-separator"
      className={cn('mx-2 my-1.5 h-px bg-glaze-n150', className)}
      {...props}
    />
  )
}

// ============================================================================
// Groups: Group / GroupLabel / GroupAction / GroupContent
// ============================================================================

export function SidebarGroup({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-group"
      className={cn(
        'group/sidebar-group relative flex w-full min-w-0 flex-col pt-3 first:pt-1',
        className,
      )}
      {...props}
    />
  )
}

export type SidebarGroupLabelProps = useRender.ComponentProps<'div'>

/**
 * Group label. Shown as a short divider in the icon rail.
 * For a collapsible label, use `render={<button type="button" onClick={…} />}`.
 */
export function SidebarGroupLabel({ className, render, ...props }: SidebarGroupLabelProps) {
  const iconRail = useIconRail()
  const label = useRender({
    defaultTagName: 'div',
    render,
    props: {
      'data-slot': 'sidebar-group-label',
      className: cn(
        'mb-1 flex h-6 shrink-0 items-center gap-1 px-3 text-xs font-medium tracking-wide text-glaze-n600 uppercase outline-none transition-colors',
        '[&:is(button)]:cursor-pointer [&:is(button)]:hover:text-glaze-n900 [&>svg]:shrink-0',
        className,
      ),
      ...props,
    },
  })

  if (iconRail) {
    return (
      <div
        data-slot="sidebar-group-label"
        aria-hidden="true"
        className="mx-auto my-1.5 h-px w-6 bg-glaze-n150"
      />
    )
  }

  return label
}

/** Small button to the right of the group label (e.g. "New"). */
export function SidebarGroupAction({ className, ...props }: React.ComponentProps<'button'>) {
  const iconRail = useIconRail()
  if (iconRail) return null
  return (
    <button
      type="button"
      data-slot="sidebar-group-action"
      className={cn(
        'glaze-hit-area [--glaze-hit-size:32px] absolute top-3 end-3 inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-glaze-n500 outline-none group-first/sidebar-group:top-1 hover:bg-glaze-n50 hover:text-glaze-n900 focus-visible:ring-2 focus-visible:ring-glaze-accent-500',
        PRESS_CLASS,
        className,
      )}
      {...props}
    />
  )
}

export function SidebarGroupContent({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sidebar-group-content"
      className={cn('flex w-full flex-col gap-0.5', className)}
      {...props}
    />
  )
}

// ============================================================================
// Menu: Menu / MenuItem / MenuButton / MenuAction / MenuBadge
// ============================================================================

export function SidebarMenu({ className, ...props }: React.ComponentProps<'ul'>) {
  return (
    <ul
      data-slot="sidebar-menu"
      className={cn('m-0 flex w-full min-w-0 list-none flex-col gap-0.5 p-0', className)}
      {...props}
    />
  )
}

export function SidebarMenuItem({ className, ...props }: React.ComponentProps<'li'>) {
  return (
    <li
      data-slot="sidebar-menu-item"
      className={cn('group/menu-item relative', className)}
      {...props}
    />
  )
}

type SidebarMenuButtonSize = 'sm' | 'default' | 'lg'

const MENU_BUTTON_SIZE: Record<SidebarMenuButtonSize, string> = {
  sm: 'h-8.5 text-xs',
  default: 'h-9.5 text-sm',
  lg: 'h-11 text-sm',
}

function menuButtonClass(active: boolean, iconRail: boolean, size: SidebarMenuButtonSize) {
  return cn(
    'relative flex w-full items-center rounded-control text-start font-medium transition-colors duration-150 ease-[cubic-bezier(0.2,0,0,1)] select-none outline-none no-underline',
    'focus-visible:ring-2 focus-visible:ring-glaze-accent-500',
    'disabled:pointer-events-none disabled:opacity-60 aria-disabled:pointer-events-none aria-disabled:opacity-60',
    '[&>span]:min-w-0 [&>span]:truncate [&>svg]:shrink-0',
    iconRail
      ? 'mx-auto h-10 w-10 justify-center p-0 [&>:not(:first-child)]:sr-only'
      : cn('gap-2.5 px-3', MENU_BUTTON_SIZE[size]),
    active
      ? 'cursor-pointer bg-glaze-accent-50 text-glaze-accent-900 hover:bg-glaze-accent-100 [&>svg:first-child]:text-glaze-accent-700'
      : 'cursor-pointer text-glaze-n700 hover:bg-glaze-n50 hover:text-glaze-n900 [&>svg:first-child]:text-glaze-n600 hover:[&>svg:first-child]:text-glaze-n900',
  )
}

export interface SidebarMenuButtonProps extends useRender.ComponentProps<'button'> {
  /** Current page */
  active?: boolean
  /** Height of the menu button */
  size?: SidebarMenuButtonSize
  /** Tooltip shown on hover when collapsed to the icon rail, usually the menu name */
  tooltip?: React.ReactNode
}

/**
 * Menu item button. Write children as "icon + `<span>` text + optional SidebarMenuBadge"; only the first child stays in the icon rail.
 * For links use `render={<a href="…" />}`.
 */
export function SidebarMenuButton({
  active = false,
  size = 'default',
  tooltip,
  render,
  className,
  ...props
}: SidebarMenuButtonProps) {
  const iconRail = useIconRail()
  const element = useRender({
    defaultTagName: 'button',
    render,
    props: {
      type: render ? undefined : 'button',
      'data-slot': 'sidebar-menu-button',
      'data-size': size,
      'data-active': active ? 'true' : undefined,
      'aria-current': active ? 'page' : undefined,
      className: cn(menuButtonClass(active, iconRail, size), className),
      ...props,
    },
  })

  if (!tooltip || !iconRail) return element

  return (
    <Tooltip>
      <TooltipTrigger render={element} delay={140} />
      <TooltipContent side="right">{tooltip}</TooltipContent>
    </Tooltip>
  )
}

export interface SidebarMenuActionProps extends React.ComponentProps<'button'> {
  /** Shown only while hovering the menu item */
  showOnHover?: boolean
}

/** Action button next to a menu item (e.g. "More"). */
export function SidebarMenuAction({ showOnHover = false, className, ...props }: SidebarMenuActionProps) {
  const iconRail = useIconRail()
  if (iconRail) return null
  return (
    <button
      type="button"
      data-slot="sidebar-menu-action"
      className={cn(
        'glaze-hit-area glaze-focus [--glaze-hit-size:32px] inline-flex h-6.5 w-6.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-glaze-n500 transition-[color,background-color,opacity] outline-none',
        'hover:bg-glaze-n100 hover:text-glaze-n900 data-popup-open:bg-glaze-n100 data-popup-open:text-glaze-n900 data-popup-open:opacity-100',
        showOnHover && '[@media(hover:hover)]:opacity-0 group-hover/menu-item:opacity-100 focus-visible:opacity-100',
        className,
      )}
      {...props}
    />
  )
}

/** Number or marker on the right of a menu item, placed inside SidebarMenuButton. */
export function SidebarMenuBadge({ className, ...props }: React.ComponentProps<'span'>) {
  const iconRail = useIconRail()
  if (iconRail) return null
  return (
    <span
      data-slot="sidebar-menu-badge"
      className={cn(
        'ms-auto inline-flex shrink-0 items-center justify-center gap-1.5 font-glaze-mono text-xs font-medium text-glaze-n600 select-none',
        className,
      )}
      {...props}
    />
  )
}

// ============================================================================
// Submenu: MenuSub / MenuSubItem / MenuSubButton
// ============================================================================

export function SidebarMenuSub({ className, ...props }: React.ComponentProps<'ul'>) {
  return (
    <ul
      data-slot="sidebar-menu-sub"
      className={cn(
        'm-0 mt-0.5 ms-4.5 flex list-none flex-col gap-0.5 border-s border-glaze-n100 p-0 ps-2.5',
        className,
      )}
      {...props}
    />
  )
}

export function SidebarMenuSubItem({ className, ...props }: React.ComponentProps<'li'>) {
  return <li data-slot="sidebar-menu-sub-item" className={cn('relative', className)} {...props} />
}

export interface SidebarMenuSubButtonProps extends useRender.ComponentProps<'button'> {
  /** Current page */
  active?: boolean
  /** Height of the submenu item */
  size?: 'sm' | 'md'
}

/** Submenu item. Shows a small dot in front when children has no icon. */
export function SidebarMenuSubButton({
  active = false,
  size = 'md',
  render,
  className,
  ...props
}: SidebarMenuSubButtonProps) {
  return useRender({
    defaultTagName: 'button',
    render,
    props: {
      type: render ? undefined : 'button',
      'data-slot': 'sidebar-menu-sub-button',
      'data-size': size,
      'data-active': active ? 'true' : undefined,
      'aria-current': active ? 'page' : undefined,
      className: cn(
        'flex w-full cursor-pointer items-center gap-2.5 rounded-control pe-2.5 ps-3 text-start font-medium transition-colors duration-150 select-none outline-none no-underline',
        'focus-visible:ring-2 focus-visible:ring-glaze-accent-500',
        '[&>span]:min-w-0 [&>span]:truncate [&>svg]:shrink-0',
        'before:size-1.5 before:shrink-0 before:rounded-full before:transition-colors has-[>svg:first-child]:before:hidden',
        size === 'sm' ? 'h-8 text-xs' : 'h-8.5 text-xs',
        active
          ? 'bg-glaze-accent-50 text-glaze-accent-900 before:bg-glaze-accent-700 enabled-hover:bg-glaze-accent-100 [&>svg:first-child]:text-glaze-accent-700'
          : 'text-glaze-n700 before:bg-glaze-n300 enabled-hover:bg-glaze-n50 enabled-hover:text-glaze-n900 enabled-hover:before:bg-glaze-n500 [&>svg:first-child]:text-glaze-n600 enabled-hover:[&>svg:first-child]:text-glaze-n900',
        className,
      ),
      ...props,
    },
  })
}

// ============================================================================
// Collapsible menu: MenuCollapsible / Trigger / Content
// A collapsible panel when expanded; in the icon rail, top-level collapsible menus become submenus that pop out to the right.
// ============================================================================

const SidebarMenuCollapsibleContext = React.createContext(false)

/** Collapsible menu group, placed inside SidebarMenuItem. */
export interface SidebarMenuCollapsibleProps
  extends Omit<React.ComponentProps<typeof BaseCollapsible.Root>, 'className'> {
  /** Classes of the collapsible group */
  className?: string
}

export function SidebarMenuCollapsible({
  className,
  children,
  open,
  defaultOpen,
  onOpenChange,
  ...props
}: SidebarMenuCollapsibleProps) {
  const flyout = useIconRail()

  if (flyout) {
    return (
      <SidebarMenuCollapsibleContext.Provider value>
        <div data-slot="sidebar-menu-collapsible" className={className}>
          <Popover>{children}</Popover>
        </div>
      </SidebarMenuCollapsibleContext.Provider>
    )
  }

  return (
    <SidebarMenuCollapsibleContext.Provider value={false}>
      <BaseCollapsible.Root
        data-slot="sidebar-menu-collapsible"
        open={open}
        defaultOpen={defaultOpen}
        onOpenChange={onOpenChange}
        className={className}
        {...props}
      >
        {children}
      </BaseCollapsible.Root>
    </SidebarMenuCollapsibleContext.Provider>
  )
}

export interface SidebarMenuCollapsibleTriggerProps
  extends React.ComponentProps<typeof BaseCollapsible.Trigger> {
  /** The submenu contains the current page */
  active?: boolean
  /** Height of the trigger row; ignored in the icon rail */
  size?: 'default' | 'sm'
}

/** Header row of the collapsible menu. children follow the SidebarMenuButton pattern; a chevron is added on the right. */
export function SidebarMenuCollapsibleTrigger({
  active = false,
  size = 'default',
  className,
  children,
  ...props
}: SidebarMenuCollapsibleTriggerProps) {
  const flyout = React.useContext(SidebarMenuCollapsibleContext)

  if (flyout) {
    return (
      <PopoverTrigger
        data-slot="sidebar-menu-collapsible-trigger"
        data-active={active ? 'true' : undefined}
        className={cn(
          menuButtonClass(active, true, 'default'),
          !active && 'data-popup-open:bg-glaze-n50 data-popup-open:text-glaze-n900',
          className,
        )}
        {...(props as React.ComponentProps<typeof PopoverTrigger>)}
      >
        {children}
      </PopoverTrigger>
    )
  }

  return (
    <BaseCollapsible.Trigger
      data-slot="sidebar-menu-collapsible-trigger"
      data-active={active ? 'true' : undefined}
      className={cn(
        'group/collapsible',
        menuButtonClass(false, false, size === 'sm' ? 'sm' : 'default'),
        active &&
          'text-glaze-accent-900 hover:bg-glaze-accent-50/70 hover:text-glaze-accent-900 [&>svg:first-child]:text-glaze-accent-700 hover:[&>svg:first-child]:text-glaze-accent-700',
        '[&>[data-slot=sidebar-menu-badge]~[data-slot=sidebar-menu-collapsible-caret]]:ms-0',
        className,
      )}
      {...props}
    >
      {children}
      <CaretDownIcon
        data-slot="sidebar-menu-collapsible-caret"
        size={14}
        weight="bold"
        className="ms-auto shrink-0 text-glaze-n500 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-data-panel-open/collapsible:rotate-180"
      />
    </BaseCollapsible.Trigger>
  )
}

/** Content of the collapsible menu, usually SidebarMenuSub. */
export function SidebarMenuCollapsibleContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof BaseCollapsible.Panel>) {
  const flyout = React.useContext(SidebarMenuCollapsibleContext)

  if (flyout) {
    return (
      <PopoverContent
        data-slot="sidebar-menu-collapsible-content"
        side="right"
        align="start"
        className={cn(
          'w-60 gap-1 p-3',
          '[&_[data-slot=sidebar-menu-sub]]:m-0 [&_[data-slot=sidebar-menu-sub]]:border-0 [&_[data-slot=sidebar-menu-sub]]:p-0',
          className,
        )}
      >
        <SidebarFlyoutContext.Provider value>{children}</SidebarFlyoutContext.Provider>
      </PopoverContent>
    )
  }

  return (
    <BaseCollapsible.Panel
      data-slot="sidebar-menu-collapsible-content"
      className={cn(
        'h-(--collapsible-panel-height) overflow-hidden transition-[height,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] data-ending-style:h-0 data-ending-style:opacity-0 data-starting-style:h-0 data-starting-style:opacity-0',
        className,
      )}
      {...props}
    >
      {children}
    </BaseCollapsible.Panel>
  )
}

// ============================================================================
// SidebarMenuSkeleton
// ============================================================================

export interface SidebarMenuSkeletonProps extends React.ComponentProps<'div'> {
  /** Shows an icon placeholder */
  showIcon?: boolean
}

export function SidebarMenuSkeleton({ showIcon = true, className, ...props }: SidebarMenuSkeletonProps) {
  return (
    <div
      data-slot="sidebar-menu-skeleton"
      className={cn('flex h-9.5 items-center gap-2.5 px-3', className)}
      {...props}
    >
      {showIcon && <Skeleton shape="circle" className="h-4.5 w-4.5 shrink-0" />}
      <Skeleton className="h-3.5 w-3/4" />
    </div>
  )
}
