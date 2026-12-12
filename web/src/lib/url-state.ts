import type { InboundMailboxView, KeyInfoField, OutboundMailboxView } from "@server/api/contract";
import {
  INBOUND_MAILBOX_VIEWS,
  KEY_INFO_FIELDS,
  OUTBOUND_MAILBOX_VIEWS,
} from "@server/api/contract";
import type { RangeKey } from "@server/dashboard/contract";
import type { Action, Category } from "@server/domain/types";
import { ACTIONS, CATEGORIES } from "@server/domain/types";
import { useCallback, useSyncExternalStore } from "react";

export const RANGE_DAYS: Record<RangeKey, number> = { "1d": 1, "7d": 7, "30d": 30 };
export const DEFAULT_RANGE: RangeKey = "7d";

export interface ViewState {
  range: RangeKey;
  q: string;
  action: Action | "";
  category: Category | "";
  escalated: boolean;
  id: string;
}

export type Filters = Omit<ViewState, "id">;

const isRange = (v: string | null): v is RangeKey => v !== null && Object.hasOwn(RANGE_DAYS, v);
const oneOf = <T extends string>(list: readonly T[], v: string | null): T | "" =>
  v !== null && (list as readonly string[]).includes(v) ? (v as T) : "";

export function parseViewState(search: string): ViewState {
  const p = new URLSearchParams(search);
  const range = p.get("range");
  return {
    range: isRange(range) ? range : DEFAULT_RANGE,
    q: (p.get("q") ?? "").trim(),
    action: oneOf(ACTIONS, p.get("action")),
    category: oneOf(CATEGORIES, p.get("category")),
    escalated: p.get("escalated") === "1",
    id: p.get("id") ?? "",
  };
}

export function serializeViewState(s: ViewState): string {
  const p = new URLSearchParams();
  if (s.range !== DEFAULT_RANGE) p.set("range", s.range);
  if (s.q) p.set("q", s.q);
  if (s.action) p.set("action", s.action);
  if (s.category) p.set("category", s.category);
  if (s.escalated) p.set("escalated", "1");
  if (s.id) p.set("id", s.id);
  const qs = p.toString();
  return qs ? `?${qs}` : "";
}

export function hasActiveFilters(f: Filters): boolean {
  return Boolean(f.q || f.action || f.category || f.escalated);
}

export const CHANGE = "viewstatechange";

let lastLocation =
  typeof window !== "undefined" ? `${window.location.pathname}${window.location.search}` : "";

function subscribe(onChange: () => void): () => void {
  const handlePopState = () => {
    const nextLocation = `${window.location.pathname}${window.location.search}`;
    const prevPath = lastLocation.split("?")[0] ?? "";
    if (prevPath && prevPath !== window.location.pathname && guard?.()) {
      window.history.pushState(null, "", lastLocation);
      setPending(nextLocation);
      return;
    }
    lastLocation = nextLocation;
    onChange();
  };
  window.addEventListener("popstate", handlePopState);
  window.addEventListener(CHANGE, onChange);
  return () => {
    window.removeEventListener("popstate", handlePopState);
    window.removeEventListener(CHANGE, onChange);
  };
}

const getSearch = () => window.location.search;
const getPath = () => window.location.pathname;

export type Page = "overview" | "glance" | "messages" | "sent" | "rules" | "settings";

export const PAGE_PATH: Record<Page, string> = {
  overview: "/dashboard/",
  glance: "/dashboard/glance",
  messages: "/dashboard/messages",
  sent: "/dashboard/sent",
  rules: "/dashboard/rules",
  settings: "/dashboard/settings",
};

export function pageOf(pathname: string): Page {
  const p = pathname.replace(/\/+$/, "");
  if (p === "/dashboard/glance") return "glance";
  if (p === "/dashboard/messages") return "messages";
  if (p === "/dashboard/sent") return "sent";
  if (p === "/dashboard/rules") return "rules";
  if (p === "/dashboard/settings") return "settings";
  return "overview";
}

export function usePage(): Page {
  return pageOf(useSyncExternalStore(subscribe, getPath));
}

export function useSearch(): string {
  return useSyncExternalStore(subscribe, getSearch);
}

export function replaceSearch(mutate: (params: URLSearchParams) => void): void {
  const params = new URLSearchParams(window.location.search);
  mutate(params);
  const qs = params.toString();
  const url = `${window.location.pathname}${qs ? `?${qs}` : ""}`;
  window.history.replaceState(null, "", url);
  lastLocation = `${window.location.pathname}${window.location.search}`;
  window.dispatchEvent(new Event(CHANGE));
}

export function replaceLocation(url: string): void {
  window.history.replaceState(null, "", url);
  lastLocation = `${window.location.pathname}${window.location.search}`;
  window.dispatchEvent(new Event(CHANGE));
}

let guard: (() => boolean) | null = null;
let pending: string | null = null;
const pendingListeners = new Set<() => void>();

export function setNavigationGuard(fn: (() => boolean) | null): void {
  guard = fn;
}

function setPending(to: string | null) {
  pending = to;
  for (const l of pendingListeners) l();
}

export function usePendingNavigation(): [string | null, (confirm: boolean) => void] {
  const to = useSyncExternalStore(
    (cb) => {
      pendingListeners.add(cb);
      return () => pendingListeners.delete(cb);
    },
    () => pending,
  );
  const resolve = useCallback((confirm: boolean) => {
    const target = pending;
    setPending(null);
    if (confirm && target) go(target);
  }, []);
  return [to, resolve];
}

function go(to: string) {
  window.history.pushState(null, "", to);
  lastLocation = `${window.location.pathname}${window.location.search}`;
  window.scrollTo(0, 0);
  window.dispatchEvent(new Event(CHANGE));
}

export function navigate(to: string): void {
  if (guard?.()) {
    setPending(to);
    return;
  }
  go(to);
}

export function useViewState(): [
  ViewState,
  (patch: Partial<ViewState>, opts?: { replace?: boolean }) => void,
] {
  const search = useSyncExternalStore(subscribe, getSearch);
  const state = parseViewState(search);
  const update = useCallback((patch: Partial<ViewState>, opts: { replace?: boolean } = {}) => {
    const next = { ...parseViewState(window.location.search), ...patch };
    const url = `${window.location.pathname}${serializeViewState(next)}`;
    if (opts.replace) window.history.replaceState(null, "", url);
    else window.history.pushState(null, "", url);
    lastLocation = `${window.location.pathname}${window.location.search}`;
    window.dispatchEvent(new Event(CHANGE));
  }, []);
  return [state, update];
}

export interface MailboxViewState {
  view: InboundMailboxView;
  q: string;
  category: Category | "";
  hasKeyInfo: KeyInfoField | "";
  unreadOnly: boolean;
  id: string;
}

export type MailboxFilters = Omit<MailboxViewState, "id">;

export function parseMailboxState(search: string): MailboxViewState {
  const p = new URLSearchParams(search);
  const rawView = oneOf(INBOUND_MAILBOX_VIEWS, p.get("view"));
  const legacyAction = oneOf(ACTIONS, p.get("action"));
  const mappedLegacy: InboundMailboxView | "" =
    legacyAction === "forward"
      ? "focus"
      : legacyAction === "inbox"
        ? "inbox"
        : legacyAction === "quarantine"
          ? "quarantine"
          : "";
  return {
    view: rawView || mappedLegacy || "focus",
    q: (p.get("q") ?? "").trim(),
    category: oneOf(CATEGORIES, p.get("category")),
    hasKeyInfo: oneOf(KEY_INFO_FIELDS, p.get("hasKeyInfo")),
    unreadOnly: p.get("unreadOnly") === "1",
    id: p.get("id") ?? "",
  };
}

export function serializeMailboxState(s: MailboxViewState): string {
  const p = new URLSearchParams();
  if (s.view !== "focus") p.set("view", s.view);
  if (s.q) p.set("q", s.q);
  if (s.category) p.set("category", s.category);
  if (s.hasKeyInfo) p.set("hasKeyInfo", s.hasKeyInfo);
  if (s.unreadOnly) p.set("unreadOnly", "1");
  if (s.id) p.set("id", s.id);
  const qs = p.toString();
  return qs ? `?${qs}` : "";
}

export function hasActiveMailboxFilters(f: MailboxFilters): boolean {
  return Boolean(f.q || f.category || f.hasKeyInfo || f.unreadOnly);
}

export function useMailboxState(): [
  MailboxViewState,
  (patch: Partial<MailboxViewState>, opts?: { replace?: boolean }) => void,
] {
  const search = useSyncExternalStore(subscribe, getSearch);
  const state = parseMailboxState(search);
  const update = useCallback(
    (patch: Partial<MailboxViewState>, opts: { replace?: boolean } = {}) => {
      const next = { ...parseMailboxState(window.location.search), ...patch };
      const url = `${window.location.pathname}${serializeMailboxState(next)}`;
      if (opts.replace) window.history.replaceState(null, "", url);
      else window.history.pushState(null, "", url);
      lastLocation = `${window.location.pathname}${window.location.search}`;
      window.dispatchEvent(new Event(CHANGE));
    },
    [],
  );
  return [state, update];
}

export const OUTBOX_TABS = ["sent", "drafts"] as const;
export type OutboxTab = (typeof OUTBOX_TABS)[number];

export interface OutboxViewState {
  tab: OutboxTab;
  view: OutboundMailboxView;
  q: string;
  id: string;
}

export type OutboxFilters = Omit<OutboxViewState, "id" | "tab">;

export function parseOutboxState(search: string): OutboxViewState {
  const p = new URLSearchParams(search);
  const tab = oneOf(OUTBOX_TABS, p.get("tab")) || "sent";
  const view = oneOf(OUTBOUND_MAILBOX_VIEWS, p.get("view")) || "sent";
  return {
    tab,
    view,
    q: (p.get("q") ?? "").trim(),
    id: p.get("id") ?? "",
  };
}

export function serializeOutboxState(s: OutboxViewState): string {
  const p = new URLSearchParams();
  if (s.tab !== "sent") p.set("tab", s.tab);
  if (s.view !== "sent") p.set("view", s.view);
  if (s.q) p.set("q", s.q);
  if (s.id) p.set("id", s.id);
  const qs = p.toString();
  return qs ? `?${qs}` : "";
}

export function hasActiveOutboxFilters(f: OutboxFilters): boolean {
  return Boolean(f.q);
}

export function useOutboxState(): [
  OutboxViewState,
  (patch: Partial<OutboxViewState>, opts?: { replace?: boolean }) => void,
] {
  const search = useSyncExternalStore(subscribe, getSearch);
  const state = parseOutboxState(search);
  const update = useCallback(
    (patch: Partial<OutboxViewState>, opts: { replace?: boolean } = {}) => {
      const next = { ...parseOutboxState(window.location.search), ...patch };
      const url = `${window.location.pathname}${serializeOutboxState(next)}`;
      if (opts.replace) window.history.replaceState(null, "", url);
      else window.history.pushState(null, "", url);
      lastLocation = `${window.location.pathname}${window.location.search}`;
      window.dispatchEvent(new Event(CHANGE));
    },
    [],
  );
  return [state, update];
}
