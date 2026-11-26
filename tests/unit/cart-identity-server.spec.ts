import { afterEach, beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ set: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: state.set }) }));
import { signalCartIdentityResponse } from "@/modules/cart/identity-server";
import { CART_IDENTITY_COOKIE } from "@/modules/cart/identity-signal";
beforeEach(() => state.set.mockClear());
afterEach(() => vi.unstubAllEnvs());
it("issues distinct noncredential invalidation hints with no cart or identity payload", async () => {
  vi.stubEnv("APP_URL", "https://example.invalid");
  await signalCartIdentityResponse();
  await signalCartIdentityResponse();
  const [a, b] = state.set.mock.calls;
  expect(a[0]).toBe(CART_IDENTITY_COOKIE);
  expect(a[1]).toMatch(/^[a-f0-9]{64}$/);
  expect(a[1]).not.toBe(b[1]);
  expect(a[2]).toEqual({
    httpOnly: false,
    secure: true,
    path: "/",
    sameSite: "lax",
    maxAge: 2592000,
  });
});
it("does not require secure-only transport for the isolated HTTP preview", async () => {
  vi.stubEnv("APP_URL", "http://localhost:3000");
  await signalCartIdentityResponse();
  expect(state.set.mock.calls[0][2].secure).toBe(false);
});
