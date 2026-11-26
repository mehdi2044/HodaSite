"use server";
import { z } from "zod";
import { readCart } from "@/modules/cart";
import { cartBadgeSnapshot } from "@/modules/cart/badge-server";
import { getRequestContext } from "@/lib/request-context";

/** Authorized cookie/session read. No cart, cookie, quote or financial writes. */
export async function readCartBadgeAction(locale: string) {
  const l = z.enum(["fa", "tr", "en"]).parse(locale);
  const { market } = await getRequestContext(l);
  return cartBadgeSnapshot(await readCart(), market.id);
}
