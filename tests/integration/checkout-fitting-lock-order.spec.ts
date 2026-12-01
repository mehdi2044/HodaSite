import { randomUUID } from "node:crypto";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { Prisma } from "@prisma/client";
const state = vi.hoisted(() => ({
  actor: "",
  customer: "",
  token: "",
  market: {} as { id: string; currency: string },
}));
vi.mock("@/modules/auth", () => ({
  auth: async () => ({ user: { id: state.actor } }),
}));
vi.mock("@/modules/customers", () => ({
  currentCustomer: () =>
    db.customer.findUnique({ where: { id: state.customer } }),
}));
vi.mock("@/lib/request-context", () => ({
  getRequestContext: async () => ({ market: state.market }),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: state.token }), set: vi.fn() }),
}));
vi.mock("@/lib/db", async (importOriginal) => {
  const { isolatedTestDatabaseUrl } =
    await import("../helpers/isolated-database");
  const url = isolatedTestDatabaseUrl(
    process.env.FITTING_EXCHANGE_TEST_DATABASE_URL,
    process.env.TEST_DATABASE_URL,
    "Checkout fitting lock order",
  );
  if (!url) return importOriginal<typeof import("@/lib/db")>();
  const { PrismaClient } = await import("@prisma/client");
  return { db: new PrismaClient({ datasources: { db: { url } } }) };
});
import { db } from "@/lib/db";
import { placeOrder, addressSchema } from "@/modules/checkout";
import { quoteCart } from "@/modules/fees";
import { configSchema } from "@/modules/fitting/contracts";
import {
  saveFittingSettings,
  saveInstantFittingSettings,
} from "@/modules/fitting/settings";
import { tokenHash } from "@/lib/secure-tokens";
import { returnFixture } from "../helpers/returns";
import { postgresQueryBarrier } from "../helpers/postgres-query-barrier";
import { timeline } from "../helpers/database-timeline";

describe.runIf(Boolean(process.env.TEST_DATABASE_URL))(
  "Store-credit coin-pack checkout and actual settings locks",
  () => {
    let original: Awaited<ReturnType<typeof db.integration.findUnique>>;
    const orderIds: string[] = [];
    beforeAll(async () => {
      state.actor = (
        await db.user.findFirstOrThrow({
          where: { roles: { some: { role: { key: "owner" } } } },
        })
      ).id;
      state.market = await db.market.findUniqueOrThrow({
        where: { code: "TR" },
      });
      original = await db.integration.findUnique({
        where: { key: "fitting-room" },
      });
      vi.stubEnv("FITTING_OPENAI_API_KEY", "fixture-key-never-sent");
    });
    beforeEach(async () => {
      const config = configSchema.parse({
        enabled: true,
        coinSalesEnabled: true,
        instantEnabled: false,
        welcomeCoins: "0",
        dailyFreeUses: 0,
        rewards: [],
        models: [
          {
            id: "woman",
            kind: "WOMAN",
            mediaId: "seed-fashion-v2-look-women-coat",
            label: { fa: "مدل", tr: "Model", en: "Model" },
            enabled: true,
          },
        ],
      });
      await db.integration.upsert({
        where: { key: "fitting-room" },
        create: {
          key: "fitting-room",
          provider: "openai",
          isActive: true,
          config,
        },
        update: { isActive: true, config },
      });
    });
    afterAll(async () => {
      for (const orderId of orderIds)
        await db.job.deleteMany({
          where: { payload: { path: ["orderId"], equals: orderId } },
        });
      if (original)
        await db.integration.update({
          where: { id: original.id },
          data: { config: original.config ?? {}, isActive: original.isActive },
        });
      else await db.integration.deleteMany({ where: { key: "fitting-room" } });
      vi.unstubAllEnvs();
      await db.$disconnect();
    });
    async function fixture() {
      const customer = await db.customer.create({
        data: {
          email: `pack-credit-${randomUUID()}@example.com`,
          isGuest: false,
        },
      });
      const f = await returnFixture(db, {
        customerId: customer.id,
        pending: true,
        quantity: 1,
        price: "100",
        coinPackCoins: "100",
      });
      await db.product.update({
        where: { id: f.variants[0].productId },
        data: { marketIds: [state.market.id] },
      });
      state.customer = customer.id;
      state.token = randomUUID();
      const cart = await db.cart.create({
        data: {
          customerId: customer.id,
          tokenHash: tokenHash(state.token),
          marketId: state.market.id,
          currency: "TRY",
          locale: "tr",
          expiresAt: new Date(Date.now() + 86400000),
          items: { create: { variantId: f.variants[0].id, quantity: 1 } },
        },
      });
      const address = addressSchema.parse({
        firstName: "Test",
        lastName: "Buyer",
        email: customer.email,
        phone: "+90 555 000 0000",
        country: "TR",
        province: "İstanbul",
        city: "Kadıköy",
        line1: "Example Street 10",
      });
      const quote = await quoteCart({
        marketId: state.market.id,
        locale: "tr",
        items: [{ variantId: f.variants[0].id, quantity: 1 }],
        address,
      });
      const credit = await db.storeCredit.create({
        data: {
          customerId: customer.id,
          currency: "TRY",
          amount: quote.total,
          balance: quote.total,
        },
      });
      return { ...f, customer, cart, address, quote, credit };
    }
    type Fixture = Awaited<ReturnType<typeof fixture>>;
    async function paidExactlyOnce(f: Fixture) {
      const rows = await db.order.findMany({
        where: { cartId: f.cart.id },
        include: { payments: true, creditUses: true },
      });
      expect(rows).toHaveLength(1);
      const order = rows[0];
      orderIds.push(order.id);
      expect(order.status).toBe("PAID");
      expect(order.totalAmount.toString()).toBe(f.quote.total);
      expect(order.payments).toHaveLength(1);
      expect(order.payments[0].method).toBe("STORE_CREDIT");
      expect(order.payments[0].status).toBe("APPROVED");
      expect(order.payments[0].amount.toString()).toBe(f.quote.total);
      expect(order.creditUses).toHaveLength(1);
      expect(order.creditUses[0].status).toBe("CONSUMED");
      expect(
        (
          await db.storeCredit.findUniqueOrThrow({ where: { id: f.credit.id } })
        ).balance.toString(),
      ).toBe("0");
      const grants = await db.fittingCoinGrant.findMany({
        where: { orderId: order.id },
      });
      expect(grants).toHaveLength(1);
      expect(grants[0].amount.toString()).toBe("100");
      const stock = await db.stockItem.findUniqueOrThrow({
        where: { id: f.stocks[0].id },
      });
      expect(stock.onHand).toBe(f.stocks[0].onHand - 1);
      expect(stock.reserved).toBe(0);
      expect(await db.invoice.count({ where: { orderId: order.id } })).toBe(1);
      return order;
    }
    it.each(
      (["instant", "paid"] as const).flatMap((writer) =>
        (["checkout", "settings"] as const).map(
          (first) => [writer, first] as const,
        ),
      ),
    )(
      "serializes %s settings with %s first, then deduplicates repeated checkout",
      async (writer, first) => {
        const f = await fixture();
        const old = await db.integration.findUniqueOrThrow({
          where: { key: "fitting-room" },
        });
        const config = configSchema.parse(old.config);
        const save = () =>
          writer === "instant"
            ? saveInstantFittingSettings({
                enabled: true,
                expectedEnabled: false,
                version: old.updatedAt.toISOString(),
                confirm: true,
              })
            : saveFittingSettings({
                config: { ...config, quality: "low" },
                version: old.updatedAt.toISOString(),
                confirm: true,
              });
        // Gate the first actual coordination lock, not a mocked lock or a sleep.
        const barrier = postgresQueryBarrier(
          db,
          (sql) =>
            first === "settings"
              ? sql.includes("pg_advisory_xact_lock(75105)")
              : sql.includes("pg_advisory_xact_lock_shared(75105)") ||
                (sql.includes('"Integration"') && sql.includes("FOR SHARE")),
          (sql) =>
            first === "checkout"
              ? sql.includes("pg_advisory_xact_lock(75105)")
              : sql.includes("pg_advisory_xact_lock_shared(75105)"),
        );
        let checkout: ReturnType<typeof placeOrder> | undefined,
          saving: ReturnType<typeof save> | undefined;
        let settled: Promise<PromiseSettledResult<unknown>[]> | undefined;
        try {
          const initial =
            first === "checkout"
              ? (checkout = placeOrder(f.address, true, 0, f.quote.total, true))
              : (saving = save());
          await Promise.race([
            barrier.entered,
            initial.then(() => {
              throw Error("Operation missed actual lock barrier");
            }),
          ]);
          if (first === "checkout") saving = save();
          else checkout = placeOrder(f.address, true, 0, f.quote.total, true);
          settled = Promise.allSettled([checkout!, saving!]);
          const contender = first === "checkout" ? saving! : checkout!;
          await Promise.race([
            barrier.contending,
            contender.then(() => {
              throw Error("Contender missed actual lock request");
            }),
          ]);
          await expect
            .poll(async () => {
              const [row] = await db.$queryRaw<
                { waiting: boolean }[]
              >`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND ${barrier.pid}=ANY(pg_blocking_pids(pid))) AS waiting`;
              return row.waiting;
            })
            .toBe(true);
          const waits =
            await db.$queryRaw`SELECT pid,wait_event_type,wait_event,pg_blocking_pids(pid) AS blockers FROM pg_stat_activity WHERE datname=current_database() AND ${barrier.pid}=ANY(pg_blocking_pids(pid))`;
          timeline("checkout.fitting.actual.wait", {
            writer,
            first,
            holderPid: barrier.pid,
            waits,
          });
          barrier.release();
          const outcomes = await settled;
          timeline("checkout.fitting.outcomes", {
            writer,
            first,
            outcomes: outcomes.map((x) =>
              x.status === "fulfilled"
                ? { status: x.status }
                : {
                    status: x.status,
                    message: String(x.reason),
                    code: x.reason?.code,
                    meta: x.reason?.meta,
                  },
            ),
          });
          if (outcomes[0].status === "rejected") {
            expect(await db.order.count({ where: { cartId: f.cart.id } })).toBe(
              0,
            );
            expect(
              await db.creditUse.count({ where: { creditId: f.credit.id } }),
            ).toBe(0);
            expect(
              (
                await db.storeCredit.findUniqueOrThrow({
                  where: { id: f.credit.id },
                })
              ).balance.toString(),
            ).toBe(f.quote.total);
          }
          expect(outcomes.map((x) => x.status)).toEqual([
            "fulfilled",
            "fulfilled",
          ]);
          const order = await paidExactlyOnce(f);
          const repeated = await Promise.all([
            placeOrder(f.address, true, 0, f.quote.total, true),
            placeOrder(f.address, true, 0, f.quote.total, true),
          ]);
          expect(repeated.map((x) => x.number)).toEqual([
            order.number,
            order.number,
          ]);
          await paidExactlyOnce(f);
        } finally {
          barrier.release();
          barrier.restore();
          if (settled) await settled;
          else await Promise.allSettled([checkout, saving]);
        }
      },
    );
    it("rolls back order, stock, credit and coins after a post-payment failure", async () => {
      const f = await fixture();
      const originalTransaction = db.$transaction.bind(db);
      const run = originalTransaction as unknown as (
        input: unknown,
        options?: unknown,
      ) => Promise<unknown>;
      db.$transaction = (async (input: unknown, options?: unknown) => {
        if (typeof input !== "function") return run(input, options);
        return run(
          (tx: Prisma.TransactionClient) =>
            input(
              new Proxy(tx, {
                get(target, key) {
                  if (key !== "cart") return Reflect.get(target, key, target);
                  return new Proxy(target.cart, {
                    get(delegate, operation) {
                      const method = Reflect.get(delegate, operation, delegate);
                      if (operation !== "update") return method;
                      return async (args: unknown) => {
                        const result: unknown = await Reflect.apply(
                          method,
                          delegate,
                          [args],
                        );
                        if (
                          (args as { data: { completedAt?: unknown } }).data
                            .completedAt
                        )
                          throw Error("INTENTIONAL_POST_PAYMENT_ROLLBACK");
                        return result;
                      };
                    },
                  });
                },
              }),
            ),
          options,
        );
      }) as typeof db.$transaction;
      try {
        await expect(
          placeOrder(f.address, true, 0, f.quote.total, true),
        ).rejects.toThrow("INTENTIONAL_POST_PAYMENT_ROLLBACK");
      } finally {
        db.$transaction = originalTransaction;
      }
      expect(await db.order.count({ where: { cartId: f.cart.id } })).toBe(0);
      expect(
        await db.creditUse.count({ where: { creditId: f.credit.id } }),
      ).toBe(0);
      expect(
        await db.fittingCoinGrant.count({
          where: { customerId: f.customer.id },
        }),
      ).toBe(0);
      expect(
        (
          await db.storeCredit.findUniqueOrThrow({ where: { id: f.credit.id } })
        ).balance.toString(),
      ).toBe(f.quote.total);
      const stock = await db.stockItem.findUniqueOrThrow({
        where: { id: f.stocks[0].id },
      });
      expect(stock.onHand).toBe(f.stocks[0].onHand);
      expect(stock.reserved).toBe(0);
      expect(
        (await db.cart.findUniqueOrThrow({ where: { id: f.cart.id } }))
          .completedAt,
      ).toBeNull();
      await placeOrder(f.address, true, 0, f.quote.total, true);
      await paidExactlyOnce(f);
    });
  },
);
