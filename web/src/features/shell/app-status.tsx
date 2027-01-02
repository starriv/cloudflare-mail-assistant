import { ArrowsClockwise, SignIn, WifiSlash, X } from "@phosphor-icons/react";
import { useIsMutating } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { queryClient, useMailboxCounts, useMe } from "@/api";
import { useMailboxExpiry } from "@/api/hooks/use-snooze-expiry";
import { applyUpdate, hideUpdate, setUnreadBadge, useAppStatus } from "@/lib/pwa";
import { useSessionExpired } from "@/lib/session";
import { useHasUnsavedWork } from "@/lib/unsaved-work";
import { SessionNotice } from "./session-notice";

const FOCUS_CHECK_INTERVAL_MS = 60_000;

function useMailboxSession(expired: boolean, dirty: boolean) {
  const { data, dataUpdatedAt, refetch } = useMe();
  const email = data?.email;
  const owner = useRef(email);
  const switched = Boolean(owner.current && email && owner.current !== email);
  // The mobile nav is unmounted while closed. Keep the shared deadline active on Overview too.
  const counts = useMailboxCounts(!expired && !switched);
  const unread = counts.data?.focusUnread;
  useMailboxExpiry(expired || switched ? null : counts.data?.nextSnoozedUntil);

  useEffect(() => {
    if (!email) return;
    owner.current ??= email;
    if (owner.current === email) return;
    void setUnreadBadge(0);
    if (dirty) return;
    queryClient.clear();
    window.location.reload();
  }, [email, dirty]);

  useEffect(() => {
    if (expired) void setUnreadBadge(0);
    else if (email && owner.current === email && unread !== undefined) void setUnreadBadge(unread);
  }, [email, unread, expired]);

  useEffect(() => {
    const check = () => {
      if (navigator.onLine && Date.now() - dataUpdatedAt > FOCUS_CHECK_INTERVAL_MS) void refetch();
    };
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, [dataUpdatedAt, refetch]);

  return switched;
}

export function AppStatus() {
  const { t } = useTranslation();
  const { offline, update, dismissed } = useAppStatus();
  const expired = useSessionExpired();
  const busy = useIsMutating() > 0;
  const dirty = useHasUnsavedWork();
  const switched = useMailboxSession(expired, dirty);
  const offerUpdate = update && !dismissed && !offline && !expired && !switched;
  const label = offline
    ? t("pwa.offline")
    : switched
      ? t("pwa.accountChanged")
      : offerUpdate
        ? t(dirty ? "pwa.saveFirst" : "pwa.newVersion")
        : "";
  const visible = Boolean(label) || expired;
  const Icon = offline ? WifiSlash : expired ? SignIn : ArrowsClockwise;
  return (
    <div
      className={
        visible
          ? "mb-2 flex min-h-11 items-center gap-2 rounded-inner bg-glaze-active-bg px-3 text-xs font-medium text-glaze-active-fg"
          : "sr-only"
      }
    >
      {visible && <Icon className="shrink-0" size={17} aria-hidden="true" />}
      {expired && !offline ? (
        <SessionNotice />
      ) : (
        <span role="status" className="flex-1">
          {label}
        </span>
      )}
      {offerUpdate && (
        <>
          <button
            type="button"
            className="glaze-focus min-h-11 min-w-11 cursor-pointer rounded-item px-1 font-semibold underline underline-offset-4 enabled-hover:decoration-2 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={busy || dirty}
            onClick={applyUpdate}
          >
            {t("pwa.update")}
          </button>
          <button
            type="button"
            aria-label={t("pwa.later")}
            className="glaze-focus group/dismiss -mr-2 grid size-11 shrink-0 cursor-pointer place-items-center rounded-full"
            onClick={hideUpdate}
          >
            <X
              size={16}
              aria-hidden="true"
              className="box-content rounded-full p-2 transition-colors group-hover/dismiss:bg-glaze-active-fg/10"
            />
          </button>
        </>
      )}
    </div>
  );
}
