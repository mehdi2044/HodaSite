import { z } from "zod";
import { getMarkets } from "@/modules/settings";
import { readCart } from "@/modules/cart";
import { db } from "@/lib/db";
import { cartBadgeSnapshot, type CartBadgeProjection } from "./badge-server";

export const cartBadgeReadSchema = z
  .object({
    locale: z.enum(["fa", "tr", "en"]),
    market: z
      .string()
      .min(1)
      .max(40)
      .regex(/^[A-Za-z0-9_-]+$/),
  })
  .strict();
export class InvalidBadgeScope extends Error {}

/** Authorization remains readCart/currentCustomer; this statement provides a
 * coherent committed revision + quantity even if the relation reader was stale.
 * No row locks, transaction/pool changes, writes or client-supplied cart IDs. */
export async function readCommittedCartProjection(
  cart: Pick<CartBadgeProjection, "id" | "tokenHash"> | null,
) {
  if (!cart) return null;
  const rows = await db.$queryRaw<CartBadgeProjection[]>`
    SELECT c.id, c."tokenHash", c."customerId", c."marketId", c.revision,
      COALESCE(jsonb_agg(jsonb_build_object('quantity', i.quantity) ORDER BY i.id)
        FILTER (WHERE i.id IS NOT NULL), '[]'::jsonb) AS items
    FROM "Cart" c LEFT JOIN "CartItem" i ON i."cartId" = c.id
    WHERE c.id = ${cart.id} AND c."tokenHash" = ${cart.tokenHash}
      AND c."completedAt" IS NULL AND c."expiresAt" > CURRENT_TIMESTAMP
    GROUP BY c.id
  `;
  return rows[0] ?? null;
}

/** The requested display market never authorizes access to a cart/customer. */
export async function readScopedCartBadge(input: unknown) {
  const { locale, market: code } = cartBadgeReadSchema.parse(input);
  const market = (await getMarkets()).find(
    (m) => m.code === code && m.isActive && m.enabledLocales.includes(locale),
  );
  if (!market) throw new InvalidBadgeScope();
  return cartBadgeSnapshot(
    await readCommittedCartProjection(await readCart()),
    market.id,
  );
}
