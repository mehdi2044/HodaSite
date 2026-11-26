import { cookies } from "next/headers";
import { signValue } from "@/lib/secure-tokens";
import { currentCustomer } from "@/modules/customers";
import { CART_BADGE_COOKIE, cartBadgeSchema } from "./badge-contract";

export type CartBadgeProjection = {
  id: string;
  tokenHash: string;
  customerId?: string | null;
  marketId: string;
  revision: number;
  items: { quantity: number }[];
};

export async function cartBadgeSnapshot(
  cart: CartBadgeProjection | null,
  marketId: string,
) {
  const customer = await currentCustomer();
  // Session revocation/identity change during the mutation must not leak even
  // a display projection of another customer's cart into the next session.
  if (cart?.customerId && cart.customerId !== customer?.id) cart = null;
  const context = signValue(
    JSON.stringify([
      "cart-badge-context-v1",
      marketId,
      customer?.id ?? null,
      customer?.sessionVersion ?? null,
    ]),
  );
  return cartBadgeSchema.parse({
    context,
    scope: signValue(
      JSON.stringify([
        "cart-badge-scope-v1",
        context,
        cart?.id ?? null,
        cart?.tokenHash ?? null,
        cart?.marketId ?? null,
      ]),
    ),
    revision: cart?.revision ?? 0,
    totalQuantity:
      cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0,
  });
}

/** Call only AFTER the awaited native transaction has committed. */
export async function committedCartBadge(
  cart: CartBadgeProjection | null,
  marketId: string,
) {
  const snapshot = await cartBadgeSnapshot(cart, marketId);
  (await cookies()).set(CART_BADGE_COOKIE, snapshot.scope, {
    httpOnly: false,
    sameSite: "lax",
    path: "/",
    maxAge: 30 * 86400,
    secure: (process.env.APP_URL ?? "").startsWith("https:"),
  });
  return snapshot;
}
