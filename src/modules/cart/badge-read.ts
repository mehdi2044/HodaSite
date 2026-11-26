import { z } from "zod";
import { getMarkets } from "@/modules/settings";
import { readCart } from "@/modules/cart";
import { cartBadgeSnapshot } from "./badge-server";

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

/** The requested display market never authorizes access to a cart/customer. */
export async function readScopedCartBadge(input: unknown) {
  const { locale, market: code } = cartBadgeReadSchema.parse(input);
  const market = (await getMarkets()).find(
    (m) => m.code === code && m.isActive && m.enabledLocales.includes(locale),
  );
  if (!market) throw new InvalidBadgeScope();
  return cartBadgeSnapshot(await readCart(), market.id);
}
