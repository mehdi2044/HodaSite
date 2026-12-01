import { describe, it, expect } from "vitest";
import {
  acceptCartBadge,
  canApplyCartBadgeRead,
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
describe("authorized read versus committed action ordering", () => {
  it("applies a newer same-scope read after an earlier action changed the store", () => {
    const starting = snapshot(1, 3),
      current = snapshot(2, 4),
      read = snapshot(3, 5);
    expect(canApplyCartBadgeRead(starting, current, read)).toBe(true);
    expect(acceptCartBadge(current, read, current.scope)).toEqual(read);
  });
  it("rejects an older read after a newer action", () =>
    expect(
      canApplyCartBadgeRead(snapshot(1), snapshot(4, 6), snapshot(3, 5)),
    ).toBe(false));
  it("rejects an equal revision with a conflicting count after a mutation", () =>
    expect(
      canApplyCartBadgeRead(snapshot(1), snapshot(2, 4), snapshot(2, 9)),
    ).toBe(false));
  it("does not compare a concurrent read across cart scopes", () =>
    expect(
      canApplyCartBadgeRead(
        snapshot(1),
        snapshot(2),
        snapshot(9, 5, "b".repeat(64)),
      ),
    ).toBe(false));
  it("rejects a read from a changed session or market context", () =>
    expect(
      canApplyCartBadgeRead(
        snapshot(1),
        snapshot(2),
        snapshot(3, 5, "a".repeat(64), "d".repeat(64)),
      ),
    ).toBe(false));
  it("allows an unchanged starting value to reconcile an expired cart identity", () => {
    const current = snapshot(2, 4),
      empty = snapshot(0, 0, "b".repeat(64));
    expect(canApplyCartBadgeRead(current, current, empty)).toBe(true);
    expect(acceptCartBadge(current, empty, empty.scope)).toEqual(empty);
  });
  it("still applies the revision guard when an unchanged read is older", () => {
    const current = snapshot(4, 6),
      read = snapshot(3, 5);
    expect(canApplyCartBadgeRead(current, current, read)).toBe(true);
    expect(acceptCartBadge(current, read, current.scope)).toBe(current);
  });
  it("does not initialize a missing authorized store from a background read", () =>
    expect(canApplyCartBadgeRead(undefined, undefined, snapshot())).toBe(
      false,
    ));
});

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
