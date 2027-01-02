import type {
  FollowUpStatus,
  InboundMailboxView,
  KeyInfoField,
  OutboundMailboxView,
} from "@server/api/contract";
import {
  FOLLOW_UP_STATUSES,
  INBOUND_MAILBOX_VIEWS,
  KEY_INFO_FIELDS,
  OUTBOUND_MAILBOX_VIEWS,
} from "@server/api/contract";
import type { RangeKey } from "@server/dashboard/contract";
import type { Action, Category } from "@server/domain/types";
import { ACTIONS, CATEGORIES } from "@server/domain/types";
import { useCallback, useEffect, useEffectEvent, useSyncExternalStore } from "react";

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

function currentLayer(): string | undefined {
  return (window.history.state as { layer?: string } | null)?.layer;
}

function go(to: string) {
  if (currentLayer()) window.history.replaceState(null, "", to);
  else window.history.pushState(null, "", to);
  lastLocation = `${window.location.pathname}${window.location.search}`;
  window.scrollTo(0, 0);
  window.dispatchEvent(new Event(CHANGE));
}

const LAYER_HANDOVER_MS = 20;
const BACK_TIMEOUT_MS = 500;
let retiring: { layer: string; timer: number } | undefined;
let returning: Promise<void> | undefined;

function stepBack() {
  returning ??= new Promise((resolve) => {
    const finish = () => {
      window.clearTimeout(limit);
      window.removeEventListener("popstate", settle);
      returning = undefined;
      resolve();
    };
    const settle = () => window.setTimeout(finish);
    const limit = window.setTimeout(finish, BACK_TIMEOUT_MS);
    window.addEventListener("popstate", settle, { once: true });
    window.history.back();
  });
}

function retireLayer(layer: string) {
  const timer = window.setTimeout(() => {
    retiring = undefined;
    if (currentLayer() === layer) stepBack();
  }, LAYER_HANDOVER_MS);
  retiring = { layer, timer };
}

function takeOverLayer(layer: string): boolean {
  if (!retiring) return false;
  const available = currentLayer() === retiring.layer;
  window.clearTimeout(retiring.timer);
  retiring = undefined;
  if (available) window.history.replaceState({ layer }, "", window.location.href);
  return available;
}

export function useBackDismiss(open: boolean, dismiss: () => boolean): void {
  const onBack = useEffectEvent(dismiss);
  useEffect(() => {
    if (!open) return;
    const layer = crypto.randomUUID();
    let entered = false;
    let closed = false;
    const push = () => window.history.pushState({ layer }, "", window.location.href);
    const enter = () => {
      if (closed) return;
      if (returning) {
        void returning.then(enter);
        return;
      }
      if (!takeOverLayer(layer)) push();
      entered = true;
    };
    const timer = window.setTimeout(enter);
    const handlePopState = () => {
      if (entered && currentLayer() !== layer && !onBack()) push();
    };
    window.addEventListener("popstate", handlePopState);
    return () => {
      closed = true;
      window.clearTimeout(timer);
      window.removeEventListener("popstate", handlePopState);
      if (entered && currentLayer() === layer) retireLayer(layer);
    };
  }, [open]);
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

function closeReader() {
  if (returning) {
    void returning.then(closeReader);
    return;
  }
  if (!new URLSearchParams(window.location.search).has("id")) return;
  if ((window.history.state as { reader?: boolean } | null)?.reader) stepBack();
  else replaceSearch((params) => params.delete("id"));
}

export function useReader(): [(id: string) => void, () => void] {
  const open = useCallback((id: string) => {
    const params = new URLSearchParams(window.location.search);
    const nested = params.has("id");
    params.set("id", id);
    const url = `${window.location.pathname}?${params}`;
    if (nested) window.history.replaceState(window.history.state, "", url);
    else window.history.pushState({ reader: true }, "", url);
    lastLocation = url;
    window.dispatchEvent(new Event(CHANGE));
  }, []);
  return [open, closeReader];
}

export interface MailboxViewState {
  view: InboundMailboxView;
  range: RangeKey | "";
  outcome: Action | "";
  q: string;
  category: Category | "unclassified" | "";
  hasAttachments: boolean;
  hasKeyInfo: KeyInfoField | "";
  readStatus: "unread" | "read" | "";
  followUp: FollowUpStatus | "";
  id: string;
}

export type MailboxFilters = Omit<MailboxViewState, "id">;

export const EMPTY_MAILBOX_FILTERS = {
  range: "",
  outcome: "",
  category: "",
  hasAttachments: false,
  hasKeyInfo: "",
  readStatus: "",
  followUp: "",
} as const satisfies Omit<MailboxFilters, "view" | "q">;

export function parseMailboxState(search: string): MailboxViewState {
  const p = new URLSearchParams(search);
  const range = p.get("range");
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
    range: isRange(range) ? range : "",
    outcome: rawView === "all" ? oneOf(ACTIONS, p.get("outcome")) : "",
    q: (p.get("q") ?? "").trim(),
    category: oneOf([...CATEGORIES, "unclassified"] as const, p.get("category")),
    hasAttachments: p.get("hasAttachments") === "1",
    hasKeyInfo: oneOf(KEY_INFO_FIELDS, p.get("hasKeyInfo")),
    readStatus: p.get("unreadOnly") === "1" ? "unread" : p.get("readOnly") === "1" ? "read" : "",
    followUp: oneOf(FOLLOW_UP_STATUSES, p.get("followUp")),
    id: p.get("id") ?? "",
  };
}

export function serializeMailboxState(s: MailboxViewState): string {
  const p = new URLSearchParams();
  if (s.view !== "focus") p.set("view", s.view);
  if (s.range) p.set("range", s.range);
  if (s.view === "all" && s.outcome) p.set("outcome", s.outcome);
  if (s.q) p.set("q", s.q);
  if (s.category) p.set("category", s.category);
  if (s.hasAttachments) p.set("hasAttachments", "1");
  if (s.hasKeyInfo) p.set("hasKeyInfo", s.hasKeyInfo);
  if (s.readStatus === "unread") p.set("unreadOnly", "1");
  if (s.readStatus === "read") p.set("readOnly", "1");
  if (s.followUp) p.set("followUp", s.followUp);
  if (s.id) p.set("id", s.id);
  const qs = p.toString();
  return qs ? `?${qs}` : "";
}

export function hasActiveMailboxFilters(f: MailboxFilters): boolean {
  return Boolean(
    f.range ||
      f.outcome ||
      f.q ||
      f.category ||
      f.hasAttachments ||
      f.hasKeyInfo ||
      f.readStatus ||
      f.followUp,
  );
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
