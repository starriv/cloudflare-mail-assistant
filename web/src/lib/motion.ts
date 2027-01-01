import type { Transition, Variants } from "motion/react";
import * as React from "react";

/**
 * Unified Design System Motion Tokens
 *
 * Three duration tiers (fast / base / emphasized), CSS transitions first.
 * All UI primitives run on pure CSS GPU-composited transitions (`transform`, `opacity`)
 * with zero JS animation loop overhead. `motion/react` is reserved strictly for
 * multi-element layout FLIP / AnimatePresence orchestration where JS adds real value.
 *
 * Duration tiers match visual mass and travel distance:
 * - Fast (150ms in / 120ms out): floating popups (Menu, ContextMenu, Menubar, Popover,
 *   PreviewCard, Tooltip, Select, Combobox, Autocomplete, NavigationMenu), tactile press,
 *   micro hover/highlight states.
 * - Base (200ms in / 150ms modal out): Tabs/SegmentedControl indicator, Switch thumb,
 *   Accordion/Collapsible, Progress/Meter, Dialog & AlertDialog, ScrollArea, Tile hover.
 * - Emphasized (300ms/220ms Drawer · 360ms Toast): large travel surfaces (Drawer slide,
 *   3D stacked Toast enter/expand/exit).
 */
export const EASE_CRISP = [0.2, 0, 0, 1] as const;
export const EASE_STANDARD = [0.22, 1, 0.36, 1] as const;

export const DURATION = {
  /** Fast popup exit (120ms) */
  exit: 0.12,
  /** Fast popup enter, press, micro interactions (150ms) */
  fast: 0.15,
  /** Standard controls, tabs, switch, accordion, dialog enter (200ms) */
  base: 0.2,
  /** Drawer slide in / out (300ms / 220ms) */
  drawerIn: 0.3,
  drawerOut: 0.22,
  /** 3D stacked Toast travel & stack expansion (360ms) */
  toast: 0.36,
} as const;

/** Reserved for multi-element JS layout FLIP transitions (e.g., Grid viewport preview) */
export const MOTION_SPRING: Transition = {
  type: "spring",
  visualDuration: 0.24,
  bounce: 0.06,
};

/** Smooth easing transition for page/section mount transitions */
export const MOTION_EASE: Transition = {
  duration: DURATION.base,
  ease: EASE_STANDARD,
};

/**
 * Tactile press depth ONLY for standalone, compact, non-anchored action controls
 * (Button, Toggle, Checkbox, Radio, ToolbarButton, steppers, close buttons).
 * Pure CSS GPU-composited `transform` — zero JS overhead.
 * Never apply to form inputs/selects, tabs, switches, large tiles, or popup triggers.
 */
export const PRESS_SCALE = 0.97;
export const PRESS_CLASS =
  "transition-[transform,background-color,color,filter,box-shadow] duration-150 ease-[cubic-bezier(0.2,0,0,1)] active:[transform:scale(0.97)]";

let reducedMotionQuery: MediaQueryList | undefined;

function motionQuery() {
  if (typeof window === "undefined") return;
  reducedMotionQuery ??= window.matchMedia?.("(prefers-reduced-motion: reduce)");
  return reducedMotionQuery;
}

function subscribeToMotionPreference(notify: () => void) {
  const query = motionQuery();
  query?.addEventListener("change", notify);
  return () => query?.removeEventListener("change", notify);
}

/** Null during SSR and hydration. Only start automatic motion after the browser opts in. */
export function useReducedMotionPreference(): boolean | null {
  return React.useSyncExternalStore(
    subscribeToMotionPreference,
    () => motionQuery()?.matches ?? false,
    () => null,
  );
}

/**
 * Context for floating overlay triggers (Menu, Popover, Tooltip, PreviewCard).
 * Any nested Button/Toggle reads this context and automatically disables press scaling
 * so the Floating UI anchor bounding box remains completely stable during open/close.
 */
const PopupTriggerContext = React.createContext(false);

export function PopupTriggerScope({ children }: { children: React.ReactNode }) {
  return React.createElement(PopupTriggerContext.Provider, { value: true }, children);
}

export function useIsPopupTrigger(): boolean {
  return React.useContext(PopupTriggerContext);
}

/**
 * Unified pure-CSS GPU-composited transition class for ALL floating popups
 * (Menu, ContextMenu, Menubar, Popover, PreviewCard, Tooltip, Select, Combobox,
 * Autocomplete, NavigationMenu). Defined in `glaze.css` using `transform` + `opacity`
 * at 150ms enter / 120ms exit with `data-instant` zero-delay switching.
 */
export const POPUP_TRANSITION_CLASS = "glaze-popup";

export const PAGE_VARIANTS: Variants = {
  initial: { opacity: 0, y: 6 },
  animate: {
    opacity: 1,
    y: 0,
    transition: MOTION_EASE,
  },
  exit: {
    opacity: 0,
    y: -3,
    transition: { duration: DURATION.exit, ease: EASE_CRISP },
  },
};

export const MOTION_TOKENS = [
  {
    name: "Fast · popups and press",
    token: "150ms / 120ms",
    spec: "cubic-bezier(0.2, 0, 0, 1)",
    use: "Menu, Popover, Tooltip, Select, Combobox, list highlight, button press",
  },
  {
    name: "Base · controls and dialogs",
    token: "200ms / 150ms",
    spec: "cubic-bezier(0.22, 1, 0.36, 1)",
    use: "Tabs, SegmentedControl, Switch, Accordion, Collapsible, Dialog, AlertDialog",
  },
  {
    name: "Slow · drawers and toasts",
    token: "300ms / 360ms",
    spec: "cubic-bezier(0.22, 1, 0.36, 1)",
    use: "Drawer (300ms in / 220ms out), Toast (360ms)",
  },
  {
    name: "Press scale",
    token: "PRESS_SCALE",
    spec: "transform: scale(0.97) · 150ms",
    use: "Only Button, Toggle, Checkbox, Radio and ToolbarButton; Select, Tabs, Switch, Tile and popup triggers do not scale",
  },
] as const;

/** Unified Surface & Control Classes */
export const POPUP_SURFACE =
  "rounded-overlay border border-glaze-n100 bg-glaze-n0 shadow-glaze-overlay outline-none";

export const PILL_CONTROL =
  "rounded-full border-0 outline-none transition-[background-color,box-shadow,color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]";

export const BOX_CONTROL =
  "rounded-inner border-0 outline-none transition-[background-color,box-shadow,color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]";

export const CONTROL_SOFT =
  "bg-glaze-n25 field-hover:bg-glaze-n100 focus:bg-glaze-n0 focus:ring-2 focus:ring-inset focus:ring-glaze-accent-500 focus-within:bg-glaze-n0 focus-within:ring-2 focus-within:ring-inset focus-within:ring-glaze-accent-500 data-popup-open:bg-glaze-n0 data-popup-open:ring-2 data-popup-open:ring-inset data-popup-open:ring-glaze-accent-500";

export const CONTROL_WHITE =
  "bg-glaze-n0 field-hover:bg-glaze-n50 focus:ring-2 focus:ring-inset focus:ring-glaze-accent-500 focus-within:ring-2 focus-within:ring-inset focus-within:ring-glaze-accent-500 data-popup-open:ring-2 data-popup-open:ring-inset data-popup-open:ring-glaze-accent-500";
