import { it, expect } from "vitest";
import { homeFidelityProfile } from "@/modules/content/home-fidelity-profile";
it("recognizes an explicitly configured Curated shop, including empty selection", () => {
  expect(homeFidelityProfile([{ type: "ShopLook", curatedLookIds: [] }])).toBe(
    "H6-CURATED-1",
  );
});
it("keeps historical PHOTO independent from Curated", () => {
  expect(
    homeFidelityProfile([{ type: "ShopLook", scene: { mode: "PHOTO" } }]),
  ).toBe("H6-PHOTO-1");
});
for (const [label, blocks] of Object.entries({
  missing: [],
  duplicate: [
    { type: "ShopLook", curatedLookIds: [] },
    { type: "ShopLook", curatedLookIds: [] },
  ],
  disabled: [{ type: "ShopLook", enabled: false, curatedLookIds: [] }],
  arbitraryPhotoBanner: [{ type: "Banner", scene: { mode: "PHOTO" } }],
  invalidCurated: [
    { type: "ShopLook", curatedLookIds: "invalid", scene: { mode: "PHOTO" } },
  ],
  untyped: [{ type: "ShopLook" }],
}))
  it(`refuses ${label}`, () =>
    expect(homeFidelityProfile(blocks)).toBe("INVALID"));
