"use client";
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import {
  CART_BADGE_COOKIE,
  cartBadgeSchema,
  sameCartBadge,
  type CartBadgeSnapshot,
} from "@/modules/cart/badge-contract";
import { CART_IDENTITY_COOKIE } from "@/modules/cart/identity-signal";
import {
  actionCartBadgeView,
  createCartBadgeView,
  invalidateCartBadgeView,
  readCartBadgeView,
  rscCartBadgeView,
  type CartBadgeView,
} from "./cart-badge-state";

// Per document only. Messages and cookies invalidate display; they authorize nothing.
type Entry = {
  view: CartBadgeView;
  request: number;
  controllers: Set<AbortController>;
};
const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
const runtimes = new Map<string, () => Promise<void>>();
let generation = 0,
  activeRoute = "",
  booted = false,
  identityInFlight = false;
let hintSeeded = false,
  lastHint: string | undefined;
let channel: BroadcastChannel | undefined;
let stopSignals: (() => void) | undefined,
  stopHintWatch: (() => void) | undefined;
let storageSequence = 0;
const notify = () => listeners.forEach((listener) => listener());
const subscribeHydration = () => () => {};
const clientHydrated = () => true;
const serverHydrated = () => false;
const cookie = (name: string) =>
  document.cookie
    .split("; ")
    .find((v) => v.startsWith(name + "="))
    ?.split("=")[1];
const cookieScope = () => cookie(CART_BADGE_COOKIE);
const identityHint = () => cookie(CART_IDENTITY_COOKIE);
function setScope(scope: string) {
  document.cookie = `${CART_BADGE_COOKIE}=${scope}; Path=/; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
}
function invalidate() {
  generation++;
  for (const entry of entries.values()) {
    entry.controllers.forEach((c) => c.abort());
    entry.request++;
    entry.view = invalidateCartBadgeView(entry.view, generation);
  }
  notify();
}
const reconcileActive = () => {
  void runtimes.get(activeRoute)?.();
};
type Signal = "invalidate" | "identity-start" | "identity-settled";
function broadcast(message: Signal) {
  if (channel) channel.postMessage(message);
  else if (typeof BroadcastChannel !== "undefined") {
    const transport = new BroadcastChannel("hoda-cart-invalidation-v1");
    transport.postMessage(message);
    transport.close();
  } else {
    try {
      localStorage.setItem(
        "hoda-cart-invalidate",
        `${message}:${Date.now()}:${++storageSequence}`,
      );
    } catch {
      /* An optional invalidation transport, never stored cart data. */
    }
  }
}
function changedHint(emit: boolean) {
  const next = identityHint();
  if (hintSeeded && next === lastHint) return false;
  hintSeeded = true;
  lastHint = next;
  identityInFlight = false;
  stopHintWatch?.();
  invalidate();
  if (emit) broadcast("identity-settled");
  reconcileActive();
  return true;
}
function watchLocalHint() {
  stopHintWatch?.();
  if ((window as Window & { cookieStore?: EventTarget }).cookieStore) return;
  // Only while an auth response is in flight, for older browsers. Local cookie
  // observation only: no network polling, retry or invented cart state.
  const timer = window.setInterval(() => changedHint(true), 100);
  const limit = window.setTimeout(() => stopHintWatch?.(), 5000);
  stopHintWatch = () => {
    clearInterval(timer);
    clearTimeout(limit);
    stopHintWatch = undefined;
  };
}
function beginIdentity(emit: boolean) {
  if (!hintSeeded) {
    lastHint = identityHint();
    hintSeeded = true;
  }
  identityInFlight = true;
  invalidate();
  watchLocalHint();
  if (emit) broadcast("identity-start");
}
export function beginCartIdentityChange() {
  beginIdentity(true);
}
/** A foreground locale/market navigation hides this document's old drawer. */
export function invalidateCartDisplayContext() {
  invalidate();
}
export function finishCartIdentityChange() {
  if (changedHint(true)) return;
  identityInFlight = false;
  stopHintWatch?.();
  broadcast("identity-settled");
  reconcileActive();
}
export function captureCartBadgeMutation() {
  return { generation, route: activeRoute };
}
export function publishCartBadge(
  snapshot: CartBadgeSnapshot,
  ticket: ReturnType<typeof captureCartBadgeMutation>,
) {
  const entry = entries.get(activeRoute);
  if (
    entry &&
    ticket.route === activeRoute &&
    ticket.generation === generation
  ) {
    const before = entry.view;
    if (snapshot.context !== before.snapshot.context) {
      // A server-observed revocation can precede the hint. Actions may invalidate
      // display, but only a fresh authorized GET may select the next identity.
      invalidate();
      reconcileActive();
      broadcast("invalidate");
      return;
    }
    entry.view = actionCartBadgeView(
      entry.view,
      snapshot,
      ticket.generation,
      cookieScope(),
      identityInFlight,
    );
    notify();
    if (
      entry.view === before &&
      snapshot.context === before.snapshot.context &&
      snapshot.scope !== cookieScope()
    ) {
      entry.view = invalidateCartBadgeView(entry.view, generation);
      notify();
      reconcileActive();
    }
  } else reconcileActive();
  broadcast("invalidate");
}

function installSignals() {
  if (stopSignals) return;
  channel =
    typeof BroadcastChannel === "undefined"
      ? undefined
      : new BroadcastChannel("hoda-cart-invalidation-v1");
  const receive = (message: unknown) => {
    if (message === "identity-start") beginIdentity(false);
    else if (message === "identity-settled") {
      if (!changedHint(false)) {
        identityInFlight = false;
        stopHintWatch?.();
        reconcileActive();
      }
    } else if (message === "invalidate") reconcileActive();
  };
  if (channel) channel.onmessage = (event) => receive(event.data);
  const focus = () => {
    if (!changedHint(false)) reconcileActive();
  };
  const visibility = () => {
    if (document.visibilityState === "visible") focus();
  };
  const history = () => {
    invalidate();
    focus();
  };
  const pageshow = (event: PageTransitionEvent) => {
    if (event.persisted) history();
  };
  const pagehide = () => invalidate();
  const offline = () => {
    stopHintWatch?.();
    invalidate();
  };
  const storage = (event: StorageEvent) => {
    if (event.key === "hoda-cart-invalidate")
      receive(event.newValue?.split(":")[0]);
  };
  const cookieStore = (window as Window & { cookieStore?: EventTarget })
    .cookieStore;
  const cookiesChanged = (event: Event) => {
    const names = event as Event & {
      changed?: { name: string }[];
      deleted?: { name: string }[];
    };
    const changed = [...(names.changed ?? []), ...(names.deleted ?? [])];
    if (changed.some((c) => c.name === CART_IDENTITY_COOKIE)) {
      changedHint(true);
      return;
    }
    // Scope cookies are shared by different display markets. They fence action
    // and read responses, but must not start cross-market cookie/GET ping-pong.
  };
  window.addEventListener("focus", focus);
  document.addEventListener("visibilitychange", visibility);
  window.addEventListener("popstate", history);
  window.addEventListener("pageshow", pageshow);
  window.addEventListener("pagehide", pagehide);
  window.addEventListener("offline", offline);
  window.addEventListener("online", focus);
  window.addEventListener("storage", storage);
  cookieStore?.addEventListener("change", cookiesChanged);
  stopSignals = () => {
    window.removeEventListener("focus", focus);
    document.removeEventListener("visibilitychange", visibility);
    window.removeEventListener("popstate", history);
    window.removeEventListener("pageshow", pageshow);
    window.removeEventListener("pagehide", pagehide);
    window.removeEventListener("offline", offline);
    window.removeEventListener("online", focus);
    window.removeEventListener("storage", storage);
    cookieStore?.removeEventListener("change", cookiesChanged);
    channel?.close();
    channel = undefined;
    stopHintWatch?.();
    stopSignals = undefined;
  };
}

export function useCartBadge(
  base: CartBadgeSnapshot,
  locale: string,
  marketCode: string,
  renderedIdentityHint?: string,
) {
  const route = `${locale}/${marketCode}`;
  const initial = useMemo(() => createCartBadgeView(base, 0), [base]);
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
  const get = useCallback(
    () => entries.get(route)?.view ?? initial,
    [route, initial],
  );
  const server = useCallback(() => initial, [initial]);
  const view = useSyncExternalStore(subscribe, get, server);
  useEffect(() => {
    const first = !booted;
    booted = true;
    if (!hintSeeded) {
      hintSeeded = true;
      lastHint = identityHint();
    }
    if (activeRoute && activeRoute !== route) invalidate();
    activeRoute = route;
    const entry = entries.get(route) ?? {
      view: createCartBadgeView(
        base,
        generation,
        !first || identityInFlight || renderedIdentityHint !== lastHint,
      ),
      request: 0,
      controllers: new Set<AbortController>(),
    };
    entries.set(route, entry);
    if (first && !entry.view.pending) setScope(base.scope);
    let disposed = false;
    const reconcile = async () => {
      if (disposed || activeRoute !== route) return;
      if (identityHint() !== lastHint) {
        changedHint(false);
        return;
      }
      const ticket = {
        generation,
        request: ++entry.request,
        route,
        identityHint: lastHint,
        cookieScope: cookieScope(),
        starting: entry.view.snapshot,
      };
      const controller = new AbortController();
      entry.controllers.add(controller);
      try {
        if (!navigator.onLine) throw new Error("OFFLINE");
        const query = new URLSearchParams({ locale, market: marketCode });
        const response = await fetch(`/api/cart/badge?${query}`, {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("UNAVAILABLE");
        const incoming = cartBadgeSchema.parse(await response.json());
        if (disposed) return;
        const result = readCartBadgeView(entry.view, incoming, ticket, {
          generation,
          request: entry.request,
          route: activeRoute,
          identityHint: identityHint(),
          cookieScope: cookieScope(),
          identityInFlight,
        });
        entry.view = result.view;
        if (result.accepted) setScope(incoming.scope);
        notify();
      } catch {
        if (
          !disposed &&
          ticket.generation === generation &&
          ticket.request === entry.request &&
          activeRoute === route
        ) {
          entry.view = invalidateCartBadgeView(entry.view, generation);
          notify();
        }
      } finally {
        entry.controllers.delete(controller);
      }
    };
    runtimes.set(route, reconcile);
    installSignals();
    if (!changedHint(false) && entry.view.pending) void reconcile();
    notify();
    return () => {
      disposed = true;
      entry.controllers.forEach((c) => c.abort());
      runtimes.delete(route);
      if (!runtimes.size) stopSignals?.();
    };
    // Only a route changes the runtime. RSC props are fenced separately below.
  }, [route]);
  useEffect(() => {
    const entry = entries.get(route);
    if (!entry || renderedIdentityHint !== lastHint) return;
    if (
      base.context !== entry.view.snapshot.context &&
      !entry.view.retiredContexts.includes(base.context)
    ) {
      entry.view = invalidateCartBadgeView(entry.view, generation);
      notify();
      reconcileActive();
    } else {
      const next = rscCartBadgeView(entry.view, base, cookieScope());
      if (next !== entry.view) {
        entry.view = next;
        notify();
      }
    }
  }, [base, route, renderedIdentityHint]);
  const scopePending =
    hydrated &&
    (view.pending ||
      identityInFlight ||
      (!entries.has(route) && renderedIdentityHint !== identityHint()));
  return {
    current: view.snapshot,
    scopePending,
    drawerReady: !scopePending && sameCartBadge(view.snapshot, base),
  };
}
