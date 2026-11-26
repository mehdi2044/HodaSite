import { describe, expect, it } from "vitest";
import {
  actionCartBadgeView,
  createCartBadgeView,
  invalidateCartBadgeView,
  readCartBadgeView,
  rscCartBadgeView,
  type CartBadgeReadBoundary,
  type CartBadgeReadTicket,
} from "@/components/storefront/cart-badge-state";
import {
  sameCartBadge,
  type CartBadgeSnapshot,
} from "@/modules/cart/badge-contract";

const a: CartBadgeSnapshot = {
  context: "a".repeat(64),
  scope: "b".repeat(64),
  revision: 9,
  totalQuantity: 3,
};
const b: CartBadgeSnapshot = {
  context: "c".repeat(64),
  scope: "d".repeat(64),
  revision: 1,
  totalQuantity: 2,
};
const pending = () => invalidateCartBadgeView(createCartBadgeView(a, 0), 1);
const ticket = (): CartBadgeReadTicket => ({
  generation: 1,
  request: 2,
  route: "fa/IR",
  identityHint: "new",
  cookieScope: a.scope,
  starting: a,
});
const boundary = (): CartBadgeReadBoundary => ({
  ...ticket(),
  identityInFlight: false,
});
describe("identity display authority", () => {
  for (const totalQuantity of [0, 2])
    it(`accepts authorized new context quantity ${totalQuantity} without RSC`, () => {
      const result = readCartBadgeView(
        pending(),
        { ...b, totalQuantity },
        ticket(),
        boundary(),
      );
      expect(result.accepted).toBe(true);
      expect(result.view.pending).toBe(false);
      expect(result.view.snapshot).toEqual({ ...b, totalQuantity });
      expect(sameCartBadge(result.view.snapshot, a)).toBe(false); // Old drawer rows stay unavailable.
      expect(result.view.retiredContexts).toContain(a.context);
    });
  for (const [label, change] of Object.entries({
    generation: { generation: 2 },
    request: { request: 3 },
    market: { route: "fa/TR" },
    language: { route: "tr/IR" },
    identityHint: { identityHint: "later" },
    pendingIdentity: { identityInFlight: true },
    scopeCookie: { cookieScope: "e".repeat(64) },
  }))
    it(`rejects a GET crossing ${label}`, () => {
      const view = pending();
      expect(
        readCartBadgeView(view, b, ticket(), { ...boundary(), ...change }),
      ).toEqual({ view, accepted: false });
    });
  it("rejects a pre-invalidation ticket even if its response is valid", () => {
    const view = pending();
    expect(
      readCartBadgeView(view, b, { ...ticket(), generation: 0 }, boundary())
        .accepted,
    ).toBe(false);
  });
  it("accepts the GET matching a newly issued scope cookie", () => {
    expect(
      readCartBadgeView(pending(), b, ticket(), {
        ...boundary(),
        cookieScope: b.scope,
      }).accepted,
    ).toBe(true);
  });
  it("never uses an old action to select the new identity", () => {
    const old = pending();
    expect(
      actionCartBadgeView(old, { ...a, revision: 100 }, 0, a.scope, false),
    ).toBe(old);
    expect(actionCartBadgeView(old, b, 1, b.scope, false)).toBe(old);
    expect(
      actionCartBadgeView(old, { ...a, revision: 100 }, 1, a.scope, true),
    ).toBe(old);
  });
  it("never uses RSC to leave pending", () => {
    const view = pending();
    expect(rscCartBadgeView(view, { ...a, revision: 100 }, a.scope)).toBe(view);
    expect(rscCartBadgeView(view, b, b.scope)).toBe(view);
  });
  it("ignores retired RSC and action after an authorized context switch", () => {
    const view = readCartBadgeView(pending(), b, ticket(), boundary()).view;
    expect(rscCartBadgeView(view, { ...a, revision: 100 }, a.scope)).toBe(view);
    expect(
      actionCartBadgeView(view, { ...a, revision: 100 }, 1, a.scope, false),
    ).toBe(view);
    expect(view.snapshot.totalQuantity).toBe(2);
  });
  it("compares revisions only inside the same scope", () => {
    const start = { ...a, revision: 999 };
    const view = invalidateCartBadgeView(createCartBadgeView(start, 0), 1);
    const read = readCartBadgeView(
      view,
      b,
      { ...ticket(), starting: start },
      boundary(),
    );
    expect(read.accepted).toBe(true);
    expect(read.view.snapshot.revision).toBe(1);
  });
  it("preserves a newer action when an older same-scope GET finishes last", () => {
    const view = actionCartBadgeView(
      createCartBadgeView(a, 1),
      { ...a, revision: 11, totalQuantity: 4 },
      1,
      a.scope,
      false,
    );
    expect(
      readCartBadgeView(
        view,
        { ...a, revision: 10, totalQuantity: 5 },
        ticket(),
        boundary(),
      ).accepted,
    ).toBe(false);
    expect(view.snapshot.totalQuantity).toBe(4);
  });
  it("accepts a newer same-scope GET after an action", () => {
    const view = actionCartBadgeView(
      createCartBadgeView(a, 1),
      { ...a, revision: 10, totalQuantity: 4 },
      1,
      a.scope,
      false,
    );
    expect(
      readCartBadgeView(
        view,
        { ...a, revision: 11, totalQuantity: 5 },
        ticket(),
        boundary(),
      ).view.snapshot.totalQuantity,
    ).toBe(5);
  });
  it("rejects equal revision with conflicting quantity and remains pending", () => {
    const read = readCartBadgeView(
      pending(),
      { ...a, totalQuantity: 6 },
      ticket(),
      boundary(),
    );
    expect(read.accepted).toBe(false);
    expect(read.view.pending).toBe(true);
    expect(read.view.snapshot).toBe(a);
  });
  it("allows reauthentication to a previously retired account through GET only", () => {
    const view = readCartBadgeView(pending(), b, ticket(), boundary()).view;
    const next = invalidateCartBadgeView(view, 2);
    const t = { ...ticket(), starting: b, generation: 2, cookieScope: b.scope };
    const result = readCartBadgeView(next, a, t, {
      ...t,
      identityInFlight: false,
    });
    expect(result.accepted).toBe(true);
    expect(result.view.retiredContexts).not.toContain(a.context);
    expect(result.view.snapshot).toBe(a);
  });
  for (const incoming of [
    { ...b, totalQuantity: -1 },
    { ...b, revision: -1 },
    { ...b, context: "customer-id" },
    { ...b, scope: "credential" },
  ])
    it(`rejects malformed authorized-body shape ${JSON.stringify(incoming)}`, () => {
      expect(
        readCartBadgeView(pending(), incoming, ticket(), boundary()).accepted,
      ).toBe(false);
    });
  it("invalidation retains no permission to show old rows or invent zero", () => {
    const view = pending();
    expect(view.pending).toBe(true);
    expect(view.snapshot.totalQuantity).toBe(3); // Hidden, not replaced with a fabricated zero.
    expect(view.generation).toBe(1);
  });
});
