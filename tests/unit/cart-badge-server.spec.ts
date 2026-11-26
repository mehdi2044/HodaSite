import { beforeEach, it, expect, vi } from "vitest";
const state = vi.hoisted(() => ({
  customer: null as null | { id: string; sessionVersion: number },
  set: vi.fn(),
}));
vi.mock("@/modules/customers", () => ({
  currentCustomer: async () => state.customer,
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: state.set }) }));
import {
  cartBadgeSnapshot,
  committedCartBadge,
} from "@/modules/cart/badge-server";
const cart = {
  id: "private-cart",
  tokenHash: "private-token-hash",
  marketId: "market-a",
  revision: 3,
  items: [{ quantity: 2 }, { quantity: 3 }],
};
beforeEach(() => {
  state.customer = null;
  state.set.mockClear();
  vi.stubEnv("AUTH_SECRET", "local-test-secret-never-a-deployed-credential");
});
it("projects saved rows, not proposed/client quantities", async () => {
  const value = await cartBadgeSnapshot(cart, "market-a");
  expect(value).toMatchObject({ revision: 3, totalQuantity: 5 });
  expect(JSON.stringify(value)).not.toContain(cart.id);
  expect(JSON.stringify(value)).not.toContain(cart.tokenHash);
  expect(state.set).not.toHaveBeenCalled();
});
it("separates markets and cart identities", async () => {
  const a = await cartBadgeSnapshot(cart, "market-a");
  const b = await cartBadgeSnapshot(cart, "market-b");
  const c = await cartBadgeSnapshot({ ...cart, id: "other-cart" }, "market-a");
  expect(a.context).not.toBe(b.context);
  expect(a.scope).not.toBe(b.scope);
  expect(c.context).toBe(a.context);
  expect(c.scope).not.toBe(a.scope);
});
it("separates customer/session generation and prevents revoked-owner display", async () => {
  const guest = await cartBadgeSnapshot(cart, "market-a");
  state.customer = { id: "customer-a", sessionVersion: 1 };
  const owned = { ...cart, customerId: "customer-a" };
  const a = await cartBadgeSnapshot(owned, "market-a");
  expect(a.context).not.toBe(guest.context);
  state.customer.sessionVersion = 2;
  expect((await cartBadgeSnapshot(owned, "market-a")).context).not.toBe(
    a.context,
  );
  state.customer = { id: "customer-b", sessionVersion: 1 };
  expect((await cartBadgeSnapshot(owned, "market-a")).totalQuantity).toBe(0);
  state.customer = null;
  expect((await cartBadgeSnapshot(owned, "market-a")).totalQuantity).toBe(0);
});
it("writes only an opaque display scope cookie, never count or credential", async () => {
  const value = await committedCartBadge(cart, "market-a");
  expect(state.set).toHaveBeenCalledWith(
    "hoda.cart.badge",
    value.scope,
    expect.objectContaining({ httpOnly: false, sameSite: "lax", path: "/" }),
  );
});
