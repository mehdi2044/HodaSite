import {
  acceptCartBadge,
  canApplyCartBadgeRead,
  cartBadgeSchema,
  sameCartBadge,
  type CartBadgeSnapshot,
} from "@/modules/cart/badge-contract";

/** Display state only. Neither generations nor messages authorize a cart. */
export type CartBadgeView = {
  snapshot: CartBadgeSnapshot;
  pending: boolean;
  generation: number;
  retiredContexts: readonly string[];
};
export type CartBadgeReadTicket = {
  generation: number;
  request: number;
  route: string;
  identityHint: string | undefined;
  cookieScope: string | undefined;
  starting: CartBadgeSnapshot;
};
export type CartBadgeReadBoundary = Omit<CartBadgeReadTicket, "starting"> & {
  identityInFlight: boolean;
};

export function createCartBadgeView(
  snapshot: CartBadgeSnapshot,
  generation: number,
  pending = false,
): CartBadgeView {
  return { snapshot, generation, pending, retiredContexts: [] };
}

export function invalidateCartBadgeView(
  view: CartBadgeView,
  generation: number,
): CartBadgeView {
  return { ...view, generation, pending: true };
}

export function readCartBadgeView(
  view: CartBadgeView,
  incoming: CartBadgeSnapshot,
  ticket: CartBadgeReadTicket,
  boundary: CartBadgeReadBoundary,
): { view: CartBadgeView; accepted: boolean } {
  const reject = { view, accepted: false };
  if (
    !cartBadgeSchema.safeParse(incoming).success ||
    boundary.identityInFlight ||
    view.generation !== ticket.generation ||
    ticket.generation !== boundary.generation ||
    ticket.request !== boundary.request ||
    ticket.route !== boundary.route ||
    ticket.identityHint !== boundary.identityHint ||
    (ticket.cookieScope !== boundary.cookieScope &&
      incoming.scope !== boundary.cookieScope)
  )
    return reject;

  if (incoming.context !== view.snapshot.context)
    return {
      accepted: true,
      view: {
        ...view,
        snapshot: incoming,
        pending: false,
        retiredContexts: [
          ...view.retiredContexts.filter((c) => c !== incoming.context),
          view.snapshot.context,
        ],
      },
    };

  if (!canApplyCartBadgeRead(ticket.starting, view.snapshot, incoming))
    return reject;
  if (
    incoming.scope === view.snapshot.scope &&
    incoming.revision === view.snapshot.revision &&
    incoming.totalQuantity !== view.snapshot.totalQuantity
  )
    return { accepted: false, view: { ...view, pending: true } };
  const next = acceptCartBadge(view.snapshot, incoming, incoming.scope);
  return {
    accepted: true,
    view: { ...view, snapshot: next, pending: false },
  };
}

export function actionCartBadgeView(
  view: CartBadgeView,
  incoming: CartBadgeSnapshot,
  generation: number,
  cookieScope: string | undefined,
  identityInFlight: boolean,
): CartBadgeView {
  if (generation !== view.generation || identityInFlight) return view;
  const next = acceptCartBadge(view.snapshot, incoming, cookieScope);
  if (next === view.snapshot) return view;
  return { ...view, snapshot: next, pending: false };
}

/** RSC can advance rows within the active scope, never choose an identity. */
export function rscCartBadgeView(
  view: CartBadgeView,
  incoming: CartBadgeSnapshot,
  cookieScope: string | undefined,
): CartBadgeView {
  if (
    view.pending ||
    incoming.context !== view.snapshot.context ||
    incoming.scope !== view.snapshot.scope ||
    view.retiredContexts.includes(incoming.context)
  )
    return view;
  const next = acceptCartBadge(view.snapshot, incoming, cookieScope);
  return sameCartBadge(next, view.snapshot)
    ? view
    : { ...view, snapshot: next };
}
