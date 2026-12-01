import type { Transition, Variants } from "motion/react";
import * as React from "react";

export const EASE_CRISP = [0.2, 0, 0, 1] as const;
export const EASE_STANDARD = [0.22, 1, 0.36, 1] as const;

export const DURATION = {
  exit: 0.12,
  fast: 0.15,
  base: 0.2,
  drawerIn: 0.3,
  drawerOut: 0.22,
  toast: 0.36,
} as const;

export const MOTION_SPRING: Transition = {
  type: "spring",
  visualDuration: 0.24,
  bounce: 0.06,
};

export const MOTION_EASE: Transition = {
  duration: DURATION.base,
  ease: EASE_STANDARD,
};

export const PRESS_SCALE = 0.97;
export const PRESS_CLASS =
  "transition-[transform,background-color,color,filter,box-shadow] duration-150 ease-[cubic-bezier(0.2,0,0,1)] active:[transform:scale(0.97)]";

const PopupTriggerContext = React.createContext(false);

export function PopupTriggerScope({ children }: { children: React.ReactNode }) {
  return React.createElement(PopupTriggerContext.Provider, { value: true }, children);
}

export function useIsPopupTrigger(): boolean {
  return React.useContext(PopupTriggerContext);
}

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

export const POPUP_SURFACE =
  "rounded-overlay border border-glaze-line bg-glaze-popup shadow-(--glaze-shadow-overlay) outline-none";

export const PILL_CONTROL =
  "rounded-full border-0 outline-none transition-[background-color,box-shadow,color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]";

export const BOX_CONTROL =
  "rounded-inner border-0 outline-none transition-[background-color,box-shadow,color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]";

export const CONTROL_SOFT =
  "bg-glaze-soft hover:bg-glaze-soft-hover focus:bg-(--glaze-control-focus-bg) focus:ring-2 focus:ring-inset focus:ring-glaze-accent focus-within:bg-(--glaze-control-focus-bg) focus-within:ring-2 focus-within:ring-inset focus-within:ring-glaze-accent data-popup-open:bg-(--glaze-control-focus-bg) data-popup-open:ring-2 data-popup-open:ring-inset data-popup-open:ring-glaze-accent";

export const CONTROL_WHITE =
  "bg-glaze-card hover:bg-glaze-soft focus:ring-2 focus:ring-inset focus:ring-glaze-accent focus-within:ring-2 focus-within:ring-inset focus-within:ring-glaze-accent data-popup-open:ring-2 data-popup-open:ring-inset data-popup-open:ring-glaze-accent";
