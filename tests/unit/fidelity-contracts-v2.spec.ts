import { describe, it, expect } from "vitest";
import {
  paintedBox,
  compactFooter,
  fullBleed,
  shopGeometry,
  type FooterMeasurement,
  type Scrollport,
  type ShopMeasurement,
} from "../fidelity/contracts-v2";
const port: Scrollport = {
  x: 0,
  y: 0,
  width: 1440,
  height: 816,
  clientWidth: 1425,
  clientLeft: 15,
  overflowY: "auto",
  gutter: "stable",
  direction: "rtl",
};
const footer: FooterMeasurement = {
  logo: { x: 1090, y: 260, width: 290, height: (290 * 2119) / 8358 },
  brand: { x: 1000, y: 200, width: 400, height: 350 },
  footer: { x: 15, y: 180, width: 1425, height: 630 },
  intrinsicRatio: 8358 / 2119,
  approvedAsset: true,
  visible: true,
  clipped: false,
  controls: [{ x: 50, y: 300, width: 200, height: 44 }],
  controlsReadable: true,
  contrast: 16,
  dock: { x: 18, y: 830, width: 400, height: 54 },
  port,
};
describe("owner-approved v2 geometry, independent measurements", () => {
  for (const width of [390, 1440])
    for (const direction of ["rtl", "ltr"]) {
      it(`accepts the native 15px gutter at ${width} ${direction}`, () => {
        const p = {
          ...port,
          width,
          clientWidth: width - 15,
          clientLeft: direction === "rtl" ? 15 : 0,
          direction,
        };
        expect(
          fullBleed(
            { x: p.clientLeft, y: 72, width: p.clientWidth, height: 720 },
            p,
          ).pass,
        ).toBe(true);
        expect(
          fullBleed(
            {
              x: p.clientLeft + 15,
              y: 72,
              width: p.clientWidth - 15,
              height: 720,
            },
            p,
          ).pass,
        ).toBe(false);
      });
    }
  it("accepts overlay/native zero-width gutter without assuming 15px", () =>
    expect(
      fullBleed(
        { x: 0, y: 72, width: 390, height: 720 },
        { ...port, width: 390, clientWidth: 390, clientLeft: 0 },
      ).pass,
    ).toBe(true));
  for (const [name, box, p] of [
    [
      "window width instead of client width",
      { x: 15, y: 0, width: 1440, height: 720 },
      port,
    ],
    ["wrong RTL origin", { x: 0, y: 0, width: 1425, height: 720 }, port],
    ["collapsed image", { x: 15, y: 0, width: 1425, height: 0 }, port],
    [
      "hidden scrollbar",
      { x: 15, y: 0, width: 1425, height: 720 },
      { ...port, overflowY: "hidden" },
    ],
    ["invalid metric", { x: 15, y: 0, width: NaN, height: 720 }, port],
  ] as const)
    it(`rejects ${name}`, () => expect(fullBleed(box, p).pass).toBe(false));
  it("accepts approved compact wordmark", () =>
    expect(compactFooter(footer).pass).toBe(true));
  it("accepts the documented responsive width inside a narrower brand column", () =>
    expect(
      compactFooter({
        ...footer,
        brand: { ...footer.brand, x: 1000, width: 245 },
        logo: { x: 1000, y: 260, width: 245, height: (245 * 2119) / 8358 },
      }).pass,
    ).toBe(true));
  for (const [name, patch] of [
    ["giant v1 logo", { logo: { ...footer.logo, width: 800 } }],
    ["illegibly small", { logo: { ...footer.logo, width: 120, height: 30 } }],
    ["distorted aspect", { logo: { ...footer.logo, height: 150 } }],
    ["different asset", { approvedAsset: false }],
    ["transparent/obscured logo", { visible: false }],
    ["ancestor clipping", { clipped: true }],
    ["insufficient contrast", { contrast: 1.2 }],
    ["unreadable links", { controlsReadable: false }],
    ["link collision", { controls: [footer.logo] }],
    [
      "dock overlays scrollport",
      { dock: { x: 18, y: 790, width: 400, height: 54 } },
    ],
    ["brand squeezes logo", { brand: { ...footer.brand, width: 160 } }],
    ["missing controls", { controls: [] }],
  ] satisfies [string, Partial<FooterMeasurement>][])
    it(`rejects footer ${name}`, () =>
      expect(compactFooter({ ...footer, ...patch }).pass).toBe(false));
  const banner: ShopMeasurement = {
    primaryCtaPresent: true,
    visiblePrices: 3,
    kind: "photo-banner",
    mode: "PHOTO",
    box: { x: 15, y: 1000, width: 1425, height: 720 },
    port,
    curatedStructure: false,
    bannerStructure: true,
    controls: [{ x: 80, y: 1200, width: 200, height: 44 }],
  };
  const curated: ShopMeasurement = {
    ...banner,
    kind: "curated",
    mode: null,
    box: { x: 67.5, y: 1000, width: 1320, height: 720 },
    curatedStructure: true,
    bannerStructure: false,
  };
  it("accepts PHOTO full-bleed and curated contained independently", () => {
    expect(shopGeometry(banner).pass).toBe(true);
    expect(shopGeometry(curated).pass).toBe(true);
  });
  for (const [name, m] of [
    ["contained PHOTO", { ...banner, box: curated.box }],
    ["full-width curated", { ...curated, box: banner.box }],
    ["wrong mode", { ...banner, mode: "COMPOSITE" }],
    ["untyped block", { ...banner, kind: null }],
    ["mislabelled curated", { ...curated, kind: "photo-banner" }],
    ["mislabelled PHOTO", { ...banner, kind: "curated" }],
    [
      "CTA outside",
      { ...curated, controls: [{ x: 1400, y: 1100, width: 80, height: 44 }] },
    ],
    ["missing CTA", { ...banner, controls: [] }],
    [
      "primary purchase CTA missing but other links remain",
      { ...banner, primaryCtaPresent: false },
    ],
    ["prices missing but CTA remains", { ...curated, visiblePrices: 0 }],
  ] satisfies [string, ShopMeasurement][])
    it(`rejects Shop ${name}`, () => expect(shopGeometry(m).pass).toBe(false));
});

describe("native nested horizontal clipping", () => {
  const frame = {
    box: { x: 55, y: 100, width: 295, height: 90 },
    clipX: true,
    clipY: false,
  };
  it("measures the painted part of a partially scrolled tab", () => {
    expect(
      paintedBox({ x: 30, y: 110, width: 80, height: 44 }, [frame]),
    ).toEqual({ x: 55, y: 110, width: 55, height: 44 });
  });
  it("excludes fully clipped offscreen carousel controls", () => {
    expect(
      paintedBox({ x: -201, y: 110, width: 80, height: 44 }, [frame]),
    ).toBeNull();
  });
  it("does not hide a genuinely escaped control without a clipping ancestor", () => {
    const escaped = { x: 1000, y: 110, width: 80, height: 44 };
    expect(paintedBox(escaped, [])).toEqual(escaped);
  });
  it("intersects nested frames in both axes", () => {
    expect(
      paintedBox({ x: 30, y: 80, width: 100, height: 80 }, [
        frame,
        {
          box: { x: 0, y: 100, width: 200, height: 40 },
          clipX: false,
          clipY: true,
        },
      ]),
    ).toEqual({ x: 55, y: 100, width: 75, height: 40 });
  });
});
