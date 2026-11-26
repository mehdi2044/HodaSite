import { describe, it, expect } from "vitest";
import {
  acceptCartBadge,
  sameCartBadge,
  cartBadgeSchema,
  loadedCartMatchesBadge,
  type CartBadgeSnapshot,
} from "@/modules/cart/badge-contract";
const snapshot = (
  revision = 1,
  totalQuantity = 3,
  scope = "a".repeat(64),
  context = "c".repeat(64),
): CartBadgeSnapshot => ({ scope, context, revision, totalQuantity });
describe("committed badge revision/scope contract", () => {
  it("keeps mixed or old drawer rows pending even when quantities coincide", () => {
    expect(
      loadedCartMatchesBadge(
        { revision: 1, items: [{ quantity: 3 }] },
        snapshot(),
      ),
    ).toBe(true);
    expect(
      loadedCartMatchesBadge(
        { revision: 1, items: [{ quantity: 3 }] },
        snapshot(2),
      ),
    ).toBe(false);
    expect(
      loadedCartMatchesBadge(
        { revision: 1, items: [{ quantity: 2 }] },
        snapshot(),
      ),
    ).toBe(false);
    expect(loadedCartMatchesBadge(null, snapshot(0, 0))).toBe(true);
  });
  it("accepts the newer committed revision immediately", () =>
    expect(acceptCartBadge(snapshot(), snapshot(2, 4), "a".repeat(64))).toEqual(
      snapshot(2, 4),
    ));
  it("rejects an older action after a newer response", () =>
    expect(
      acceptCartBadge(snapshot(4, 6), snapshot(2, 3), "a".repeat(64)),
    ).toEqual(snapshot(4, 6)));
  it("rejects an old RSC patch", () =>
    expect(
      acceptCartBadge(snapshot(3, 0), snapshot(1, 3), "a".repeat(64)),
    ).toEqual(snapshot(3, 0)));
  it("accepts committed removal and zero without inventing a count", () =>
    expect(
      acceptCartBadge(snapshot(), snapshot(2, 0), "a".repeat(64)).totalQuantity,
    ).toBe(0));
  it("rejects equal revision with inconsistent quantity", () =>
    expect(acceptCartBadge(snapshot(), snapshot(1, 9), "a".repeat(64))).toEqual(
      snapshot(),
    ));
  it("does not compare revision numbers across cart scopes", () =>
    expect(
      acceptCartBadge(
        snapshot(9),
        snapshot(1, 1, "b".repeat(64)),
        "b".repeat(64),
      ),
    ).toEqual(snapshot(1, 1, "b".repeat(64))));
  it("rejects a losing first-cart response even with a larger revision", () =>
    expect(
      acceptCartBadge(
        snapshot(1, 1, "b".repeat(64)),
        snapshot(9),
        "b".repeat(64),
      ),
    ).toEqual(snapshot(1, 1, "b".repeat(64))));
  for (const label of [
    "other market",
    "other customer",
    "revoked session",
    "guest after logout",
  ])
    it(`rejects ${label} context`, () =>
      expect(
        acceptCartBadge(
          snapshot(),
          snapshot(4, 9, "a".repeat(64), "d".repeat(64)),
          "a".repeat(64),
        ),
      ).toEqual(snapshot()));
  it("does not accept an absent cookie scope", () =>
    expect(acceptCartBadge(snapshot(), snapshot(2), undefined)).toEqual(
      snapshot(),
    ));
  for (const data of [
    { revision: -1 },
    { revision: 1.5 },
    { totalQuantity: -1 },
    { totalQuantity: 10001 },
    { scope: "token" },
    { context: "customer-id" },
  ])
    it(`rejects malformed server projection ${JSON.stringify(data)}`, () =>
      expect(
        cartBadgeSchema.safeParse({ ...snapshot(), ...data }).success,
      ).toBe(false));
  it("keeps drawer pending until scope/revision/quantity match", () => {
    expect(sameCartBadge(snapshot(), snapshot())).toBe(true);
    expect(sameCartBadge(snapshot(), snapshot(2))).toBe(false);
    expect(sameCartBadge(snapshot(), snapshot(1, 4))).toBe(false);
    expect(sameCartBadge(snapshot(), snapshot(1, 3, "b".repeat(64)))).toBe(
      false,
    );
  });
});
