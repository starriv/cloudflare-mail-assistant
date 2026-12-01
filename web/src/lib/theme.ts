import { useCallback, useSyncExternalStore } from "react";

export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

const STORAGE_KEY = "color-scheme";
const THEME_EVENT = "glazethemechange";
const DARK_QUERY = "(prefers-color-scheme: dark)";

function readStoredPreference(): ThemePreference {
  if (typeof window === "undefined") return "system";
  try {
    const v = window.localStorage.getItem(STORAGE_KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

export function getSystemTheme(): ResolvedTheme {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "light";
  return window.matchMedia(DARK_QUERY).matches ? "dark" : "light";
}

function applyMeta(pref: ThemePreference) {
  if (typeof document === "undefined") return;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = pref === "system" ? "light dark" : pref;
  }
}

export function setThemePreference(pref: ThemePreference): void {
  try {
    if (pref === "system") {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORAGE_KEY, pref);
    }
  } catch {}
  applyMeta(pref);
  window.dispatchEvent(new Event(THEME_EVENT));
}

export function toggleTheme(): void {
  const pref = readStoredPreference();
  const sys = getSystemTheme();
  const current: ResolvedTheme = pref === "system" ? sys : pref;
  const target: ResolvedTheme = current === "dark" ? "light" : "dark";
  setThemePreference(target === sys ? "system" : target);
}

function subscribeTheme(onChange: () => void): () => void {
  const mql = window.matchMedia(DARK_QUERY);
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === STORAGE_KEY) {
      applyMeta(readStoredPreference());
      onChange();
    }
  };
  mql.addEventListener("change", onChange);
  window.addEventListener("storage", onStorage);
  window.addEventListener(THEME_EVENT, onChange);
  return () => {
    mql.removeEventListener("change", onChange);
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(THEME_EVENT, onChange);
  };
}

function getSnapshot(): string {
  const pref = readStoredPreference();
  const sys = getSystemTheme();
  return `${pref}:${sys}`;
}

export function useTheme(): {
  preference: ThemePreference;
  system: ResolvedTheme;
  resolved: ResolvedTheme;
  setPreference: (pref: ThemePreference) => void;
  toggle: () => void;
} {
  const snap = useSyncExternalStore(subscribeTheme, getSnapshot, () => "system:light");
  const [prefRaw, sysRaw] = snap.split(":");
  const preference: ThemePreference =
    prefRaw === "light" || prefRaw === "dark" ? prefRaw : "system";
  const system: ResolvedTheme = sysRaw === "dark" ? "dark" : "light";
  const resolved: ResolvedTheme = preference === "system" ? system : preference;

  const setPreference = useCallback((next: ThemePreference) => setThemePreference(next), []);
  const toggle = useCallback(() => toggleTheme(), []);

  return { preference, system, resolved, setPreference, toggle };
}
