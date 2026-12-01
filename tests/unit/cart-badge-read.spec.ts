import { beforeEach, it, expect, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  markets: vi.fn(),
  cart: vi.fn(),
  snapshot: vi.fn(),
  query: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ db: { $queryRaw: mocks.query } }));
vi.mock("@/modules/settings", () => ({ getMarkets: mocks.markets }));
vi.mock("@/modules/cart", () => ({ readCart: mocks.cart }));
vi.mock("@/modules/cart/badge-server", () => ({
  cartBadgeSnapshot: mocks.snapshot,
}));
import { readScopedCartBadge } from "@/modules/cart/badge-read";
import { GET } from "@/app/api/cart/badge/route";
const snapshot = {
  scope: "a".repeat(64),
  context: "b".repeat(64),
  revision: 2,
  totalQuantity: 3,
};
const projection = {
  id: "authorized-cart",
  tokenHash: "server-hash",
  customerId: null,
  marketId: "market-a",
  revision: 2,
  items: [{ quantity: 3 }],
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.markets.mockResolvedValue([
    { id: "market-a", code: "A", isActive: true, enabledLocales: ["fa", "en"] },
    { id: "market-b", code: "B", isActive: true, enabledLocales: ["tr", "en"] },
    { id: "inactive", code: "OFF", isActive: false, enabledLocales: ["en"] },
  ]);
  mocks.cart.mockResolvedValue({
    id: "authorized-cart",
    tokenHash: "server-hash",
  });
  mocks.query.mockResolvedValue([projection]);
  mocks.snapshot.mockResolvedValue(snapshot);
});
it("delegates authorization to the existing cart reader, with the requested configured market", async () => {
  expect(await readScopedCartBadge({ locale: "en", market: "B" })).toEqual(
    snapshot,
  );
  expect(mocks.cart).toHaveBeenCalledTimes(1);
  expect(mocks.snapshot).toHaveBeenCalledWith(projection, "market-b");
});
it("uses one MVCC projection statement instead of quantities from a stale relation read", async () => {
  mocks.cart.mockResolvedValue({
    id: "authorized-cart",
    tokenHash: "server-hash",
    revision: 0,
    items: [],
  });
  await readScopedCartBadge({ locale: "en", market: "A" });
  expect(mocks.query).toHaveBeenCalledTimes(1);
  expect(mocks.query.mock.calls[0].slice(1)).toEqual([
    "authorized-cart",
    "server-hash",
  ]);
  expect(mocks.snapshot).toHaveBeenCalledWith(projection, "market-a");
});
it("an authorized absent or completed cart returns an empty projection without a fabricated revision", async () => {
  mocks.cart.mockResolvedValue(null);
  await readScopedCartBadge({ locale: "en", market: "A" });
  expect(mocks.query).not.toHaveBeenCalled();
  expect(mocks.snapshot).toHaveBeenCalledWith(null, "market-a");
});
it("does not accept identity, token, revision or client quantity as read authority", async () => {
  for (const extra of [
    { customerId: "foreign" },
    { cartId: "foreign" },
    { totalQuantity: 99 },
    { revision: 999 },
    { token: "forged" },
  ])
    await expect(
      readScopedCartBadge({ locale: "en", market: "A", ...extra }),
    ).rejects.toThrow();
  expect(mocks.cart).not.toHaveBeenCalled();
});
for (const input of [
  { locale: "de", market: "A" },
  { locale: "en", market: "unknown" },
  { locale: "en", market: "OFF" },
  { locale: "tr", market: "A" },
  { locale: "en", market: "../A" },
  { locale: "en", market: "A".repeat(41) },
])
  it(`refuses invalid scope ${JSON.stringify(input)} before any cart read`, async () => {
    await expect(readScopedCartBadge(input)).rejects.toThrow();
    expect(mocks.cart).not.toHaveBeenCalled();
  });
it("serves a private, non-cacheable same-origin projection without adding cookies", async () => {
  const response = await GET(
    new Request("https://storefront.invalid/api/cart/badge?locale=en&market=A"),
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(snapshot);
  expect(response.headers.get("cache-control")).toBe(
    "private, no-store, max-age=0",
  );
  expect(response.headers.get("vary")).toBe("Cookie");
  expect(response.headers.get("cross-origin-resource-policy")).toBe(
    "same-origin",
  );
  expect(response.headers.get("set-cookie")).toBeNull();
});
it("does not cache a prior revision across requests", async () => {
  const request = () =>
    new Request("https://storefront.invalid/api/cart/badge?locale=en&market=A");
  expect((await (await GET(request())).json()).revision).toBe(2);
  mocks.snapshot.mockResolvedValue({
    ...snapshot,
    revision: 3,
    totalQuantity: 4,
  });
  expect((await (await GET(request())).json()).revision).toBe(3);
  expect(mocks.cart).toHaveBeenCalledTimes(2);
});
it("returns 400 for unsupported locales/markets, never a fabricated zero", async () => {
  const response = await GET(
    new Request("https://storefront.invalid/api/cart/badge?locale=tr&market=A"),
  );
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: "INVALID_SCOPE" });
});
it("reports an unavailable read as 503 without exposing internal error details", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    mocks.cart.mockRejectedValue(new Error("private internal diagnostic"));
    const response = await GET(
      new Request(
        "https://storefront.invalid/api/cart/badge?locale=en&market=A",
      ),
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "UNAVAILABLE" });
  } finally {
    log.mockRestore();
  }
});
