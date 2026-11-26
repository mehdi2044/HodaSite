import { z } from "zod";

/** Display projection only. Neither field is an authorization credential. */
export const CART_BADGE_COOKIE = "hoda.cart.badge";
export const cartBadgeSchema = z.object({
  scope: z.string().regex(/^[a-f0-9]{64}$/),
  context: z.string().regex(/^[a-f0-9]{64}$/),
  revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  totalQuantity: z.number().int().min(0).max(10000),
});
export type CartBadgeSnapshot = z.infer<typeof cartBadgeSchema>;

/** A changed object reference cannot make a newer same-scope read stale. */
export function canApplyCartBadgeRead(
  starting: CartBadgeSnapshot | undefined,
  current: CartBadgeSnapshot | undefined,
  incoming: CartBadgeSnapshot,
) {
  if (!current || current.context !== incoming.context) return false;
  return (
    current === starting ||
    (current.scope === incoming.scope && incoming.revision > current.revision)
  );
}

/** Revisions are ordered ONLY within a server-issued scope. */
export function acceptCartBadge(
  current: CartBadgeSnapshot,
  incoming: CartBadgeSnapshot,
  cookieScope: string | undefined,
): CartBadgeSnapshot {
  if (
    !cartBadgeSchema.safeParse(incoming).success ||
    incoming.context !== current.context ||
    incoming.scope !== cookieScope
  )
    return current;
  if (incoming.scope !== current.scope) return incoming;
  // Equal revision with a different count is not an authoritative newer state.
  return incoming.revision > current.revision ? incoming : current;
}

export function sameCartBadge(a: CartBadgeSnapshot, b: CartBadgeSnapshot) {
  return (
    a.context === b.context &&
    a.scope === b.scope &&
    a.revision === b.revision &&
    a.totalQuantity === b.totalQuantity
  );
}

/** A drawer cannot claim the badge revision while rendering different rows. */
export function loadedCartMatchesBadge(
  cart: { revision: number; items: { quantity: number }[] } | null,
  snapshot: CartBadgeSnapshot,
) {
  return (
    (cart?.revision ?? 0) === snapshot.revision &&
    (cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0) ===
      snapshot.totalQuantity
  );
}
