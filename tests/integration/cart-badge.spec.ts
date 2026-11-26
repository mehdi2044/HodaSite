import { randomUUID } from "node:crypto";
import { FixtureLifecycle } from "../helpers/fixture-lifecycle";
const lifecycle = new FixtureLifecycle();
const it = (name: string, body: () => Promise<void>) =>
  test(name, lifecycle.track(body));
import { afterAll, beforeEach, describe, expect, it as test, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
const actor = vi.hoisted(() => ({ cookies: new Map<string, string>() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (key: string) => ({ value: actor.cookies.get(key) }),
    set: (key: string, value: string) => actor.cookies.set(key, value),
  }),
}));
vi.mock("@/modules/customers", () => ({ currentCustomer: async () => null }));
import { db } from "@/lib/db";
import { tokenHash } from "@/lib/secure-tokens";
import { changeCart, addSceneCartItems, readCart } from "@/modules/cart";
import { cartBadgeSnapshot } from "@/modules/cart/badge-server";
import { readCommittedCartProjection } from "@/modules/cart/badge-read";
import { CART_BADGE_COOKIE } from "@/modules/cart/badge-contract";

describe.skipIf(!process.env.TEST_DATABASE_URL)(
  "PostgreSQL committed cart badge",
  () => {
    const observer = new PrismaClient();
    beforeEach(() => lifecycle.ready());
    const products: string[] = [];
    async function fixture() {
      actor.cookies.clear();
      actor.cookies.set("market", "TR");
      const market = await db.market.findUniqueOrThrow({
        where: { code: "TR" },
      });
      const source = await db.variant.findFirstOrThrow({
        include: { product: true },
      });
      const key = randomUUID();
      const product = await db.product.create({
        data: {
          slugI18n: { fa: key, en: key, tr: key },
          titleI18n: { fa: key, en: key, tr: key },
          descriptionI18n: {},
          categoryId: source.product.categoryId,
          gender: source.product.gender,
          status: "ACTIVE",
          marketIds: [market.id],
          basePriceAmount: "10",
        },
      });
      products.push(product.id);
      const variant = await db.variant.create({
        data: {
          productId: product.id,
          colorId: source.colorId,
          sizeId: source.sizeId,
          sku: "BADGE-" + key,
        },
      });
      const warehouse = await db.warehouse.findFirstOrThrow();
      await db.stockItem.create({
        data: { variantId: variant.id, warehouseId: warehouse.id, onHand: 100 },
      });
      await db.marketPrice.create({
        data: {
          marketId: market.id,
          variantId: variant.id,
          amount: "100",
          currency: market.currency,
        },
      });
      const token = randomUUID();
      actor.cookies.set("hoda.cart", token);
      const cart = await db.cart.create({
        data: {
          tokenHash: tokenHash(token),
          marketId: market.id,
          locale: "tr",
          currency: market.currency,
          expiresAt: new Date(Date.now() + 86400000),
        },
      });
      return { cart, market, variant };
    }
    afterAll(async () => {
      await lifecycle.ready();
      if (products.length)
        await db.product.updateMany({
          where: { id: { in: products } },
          data: { deletedAt: new Date() },
        });
      await observer.$disconnect();
      await db.$disconnect();
    });
    it("returns real saved quantities/revision visible to another connection after COMMIT", async () => {
      const { cart, variant } = await fixture();
      const snapshot = await changeCart("tr", variant.id, 3);
      const saved = await observer.cart.findUniqueOrThrow({
        where: { id: cart.id },
        include: { items: true },
      });
      it("projects revision and rows from one committed state after the relation input became stale", async () => {
        const { cart, variant } = await fixture();
        const old = await readCart();
        await changeCart("tr", variant.id, 2);
        const projection = await readCommittedCartProjection(old);
        expect(old!.revision).toBe(0);
        expect(old!.items).toEqual([]);
        expect(projection!.id).toBe(cart.id);
        expect(projection!.revision).toBe(1);
        expect(projection!.items).toEqual([{ quantity: 2 }]);
      });
      it("does not expose an uncommitted revision or item change from another connection", async () => {
        const { cart, variant } = await fixture();
        await changeCart("tr", variant.id, 1);
        const authorized = await readCart();
        let changed!: () => void, release!: () => void;
        const ready = new Promise<void>((r) => {
          changed = r;
        });
        const gate = new Promise<void>((r) => {
          release = r;
        });
        const transaction = observer.$transaction(async (tx) => {
          await tx.cart.update({
            where: { id: cart.id },
            data: { revision: { increment: 1 } },
          });
          await tx.cartItem.updateMany({
            where: { cartId: cart.id },
            data: { quantity: 2 },
          });
          changed();
          await gate;
        });
        await ready;
        try {
          const before = await readCommittedCartProjection(authorized);
          expect(before!.revision).toBe(1);
          expect(before!.items).toEqual([{ quantity: 1 }]);
        } finally {
          release();
          await transaction;
        }
        const after = await readCommittedCartProjection(authorized);
        expect(after!.revision).toBe(2);
        expect(after!.items).toEqual([{ quantity: 2 }]);
      });
      expect(snapshot.revision).toBe(saved.revision);
      expect(snapshot.totalQuantity).toBe(3);
      expect(saved.items.map((i) => i.quantity)).toEqual([3]);
      expect(actor.cookies.get(CART_BADGE_COOKIE)).toBe(snapshot.scope);
    });
    it("does not publish before a real concurrent row lock is released", async () => {
      const { cart, variant } = await fixture();
      let release!: () => void, locked!: () => void;
      const barrier = new Promise<void>((r) => {
        release = r;
      });
      const ready = new Promise<void>((r) => {
        locked = r;
      });
      const blocker = observer.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Cart" WHERE id=${cart.id} FOR UPDATE`;
        locked();
        await barrier;
      });
      await ready;
      let resolved = false;
      const mutation = changeCart("tr", variant.id, 2).then((v) => {
        resolved = true;
        return v;
      });
      try {
        // Observe the actual PostgreSQL wait, without inventing a timed delay.
        let waiting = false;
        for (let i = 0; i < 100 && !waiting; i++) {
          const rows = await observer.$queryRaw<
            { n: bigint }[]
          >`SELECT count(*) AS n FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE '%Cart%FOR UPDATE%'`;
          waiting = Number(rows[0].n) > 0;
        }
        expect(waiting).toBe(true);
        expect(resolved).toBe(false);
        expect(actor.cookies.has(CART_BADGE_COOKIE)).toBe(false);
      } finally {
        release();
        await blocker;
      }
      expect((await mutation).totalQuantity).toBe(2);
    });
    it("serializes real concurrent adds with distinct revisions and no lost quantity", async () => {
      const { cart, variant } = await fixture();
      const results = await Promise.all([
        changeCart("tr", variant.id, 1, true),
        changeCart("tr", variant.id, 2, true),
      ]);
      expect(results.map((v) => v.revision).sort()).toEqual([1, 2]);
      expect(results.find((v) => v.revision === 2)!.totalQuantity).toBe(3);
      const saved = await observer.cart.findUniqueOrThrow({
        where: { id: cart.id },
        include: { items: true },
      });
      expect(saved.items[0].quantity).toBe(3);
    });
    it("rolls back an internal write and exposes no success snapshot or cookie", async () => {
      const { cart, variant } = await fixture();
      await expect(
        addSceneCartItems("tr", [variant.id], async (tx) => {
          await tx.cartItem.create({
            data: { cartId: cart.id, variantId: variant.id, quantity: 5 },
          });
          await tx.cart.update({
            where: { id: cart.id },
            data: { revision: { increment: 1 } },
          });
          throw new Error("intentional failure after write");
        }),
      ).rejects.toThrow("intentional failure after write");
      const saved = await observer.cart.findUniqueOrThrow({
        where: { id: cart.id },
        include: { items: true },
      });
      expect(saved.revision).toBe(0);
      expect(saved.items).toEqual([]);
      expect(actor.cookies.has(CART_BADGE_COOKIE)).toBe(false);
    });
    it("removes and re-adds a set idempotently with genuine revision counts", async () => {
      const { variant } = await fixture();
      const first = await addSceneCartItems("tr", [variant.id], async () => {});
      const same = await addSceneCartItems("tr", [variant.id], async () => {});
      expect(same).toEqual(first);
      expect((await changeCart("tr", variant.id, 0)).totalQuantity).toBe(0);
      const again = await addSceneCartItems("tr", [variant.id], async () => {});
      expect(again.totalQuantity).toBe(1);
      expect(again.revision).toBe(first.revision + 2);
    });
    it("rejects wrong-market writes and keeps an authorized refreshed snapshot", async () => {
      const { market, variant } = await fixture();
      const first = await changeCart("tr", variant.id, 1);
      actor.cookies.set("market", "IR");
      await expect(changeCart("fa", variant.id, 2)).rejects.toThrow();
      expect(await cartBadgeSnapshot(await readCart(), market.id)).toEqual(
        first,
      );
      const other = await db.market.findUniqueOrThrow({
        where: { code: "IR" },
      });
      expect(
        (await cartBadgeSnapshot(await readCart(), other.id)).context,
      ).not.toBe(first.context);
    });
  },
);
