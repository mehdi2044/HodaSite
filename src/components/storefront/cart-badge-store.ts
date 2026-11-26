"use client";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { readCartBadgeAction } from "@/app/[locale]/cart-badge-actions";
import {
  CART_BADGE_COOKIE,
  acceptCartBadge,
  sameCartBadge,
  type CartBadgeSnapshot,
} from "@/modules/cart/badge-contract";

// Per document only; never shared by SSR requests or persisted quantities.
const values = new Map<string, CartBadgeSnapshot>();
const listeners = new Set<() => void>();
let channel: BroadcastChannel | undefined;
const notify = () => listeners.forEach((listener) => listener());
const subscribeHydration = () => () => {};
const clientHydrated = () => true;
const serverHydrated = () => false;
function cookieScope() {
  return document.cookie
    .split("; ")
    .find((v) => v.startsWith(CART_BADGE_COOKIE + "="))
    ?.split("=")[1];
}
function accept(snapshot: CartBadgeSnapshot) {
  const previous = values.get(snapshot.context);
  if (!previous) return;
  const next = acceptCartBadge(previous, snapshot, cookieScope());
  if (next !== previous) {
    values.set(snapshot.context, next);
    notify();
  }
}

/** Called exclusively with a successful, committed Server Action result. */
export function publishCartBadge(snapshot: CartBadgeSnapshot) {
  accept(snapshot);
  // This message carries no count/scope and never changes a badge itself.
  channel?.postMessage("invalidate");
  if (!channel) {
    try {
      localStorage.setItem("hoda-cart-invalidate", String(Date.now()));
    } catch {
      /* Optional transport only. */
    }
  }
}

export function useCartBadge(base: CartBadgeSnapshot, locale: string) {
  const hydrated = useSyncExternalStore(
    subscribeHydration,
    clientHydrated,
    serverHydrated,
  );
  const subscribe = useCallback((listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  const get = useCallback(() => values.get(base.context) ?? base, [base]);
  const server = useCallback(() => base, [base]);
  const current = useSyncExternalStore(subscribe, get, server);
  useEffect(() => {
    if (!values.has(base.context)) {
      values.set(base.context, base);
      // A fresh, authorized document establishes its display scope. No token
      // or quantity is written, and server authorization never reads this cookie.
      document.cookie = `${CART_BADGE_COOKIE}=${base.scope}; Path=/; SameSite=Lax`;
      notify();
    } else accept(base); // A stale RSC patch cannot roll back an action result.
  }, [base]);
  useEffect(() => {
    let disposed = false;
    let request = 0;
    const reconcile = async () => {
      const started = ++request;
      const scopeAtStart = cookieScope();
      const valueAtStart = values.get(base.context);
      notify();
      try {
        const snapshot = await readCartBadgeAction(locale);
        if (disposed || started !== request || scopeAtStart !== cookieScope())
          return;
        if (snapshot.context !== base.context) {
          // Auth/market changed in another tab: a new document clears the old
          // session projection instead of comparing unrelated revision counters.
          window.location.reload();
          return;
        }
        // A read may establish a new display scope (expired cart, market/session
        // transition). Never let an in-flight read overwrite a later mutation.
        if (values.get(base.context) !== valueAtStart) return;
        if (snapshot.scope !== scopeAtStart)
          document.cookie = `${CART_BADGE_COOKIE}=${snapshot.scope}; Path=/; SameSite=Lax`;
        accept(snapshot);
      } catch {
        // Keep the last confirmed value. No optimistic count or synthetic retry.
      }
    };
    const focus = () => {
      void reconcile();
    };
    channel =
      typeof BroadcastChannel === "undefined"
        ? undefined
        : new BroadcastChannel("hoda-cart-invalidation-v1");
    const activeChannel = channel;
    if (activeChannel)
      activeChannel.onmessage = (event) => {
        if (event.data === "invalidate") void reconcile();
      };
    window.addEventListener("focus", focus);
    const storage = (event: StorageEvent) => {
      if (event.key === "hoda-cart-invalidate") void reconcile();
    };
    window.addEventListener("storage", storage);
    return () => {
      disposed = true;
      window.removeEventListener("focus", focus);
      window.removeEventListener("storage", storage);
      activeChannel?.close();
      if (channel === activeChannel) channel = undefined;
    };
  }, [base.context, locale]);
  const scopePending =
    hydrated && Boolean(cookieScope() && cookieScope() !== current.scope);
  return {
    current,
    scopePending,
    drawerReady: !scopePending && sameCartBadge(current, base),
  };
}
