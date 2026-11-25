import type { Page } from "@playwright/test";
import { createHash } from "node:crypto";
import approvedWordmark from "../fixtures/moda4-wordmark-approved.json";

export const CONTRACT_VERSION = "moda4-owner-20261125-v2";
export type Box = { x: number; y: number; width: number; height: number };
export type Clip = { box: Box; clipX: boolean; clipY: boolean };
// Only descendant clipping frames participate; the outer page may be scrolled
// away from the Shop without changing its logical section geometry.
export function paintedBox(box: Box, clips: Clip[]): Box | null {
  let left = box.x,
    top = box.y,
    right = box.x + box.width,
    bottom = box.y + box.height;
  for (const clip of clips) {
    if (clip.clipX) {
      left = Math.max(left, clip.box.x);
      right = Math.min(right, clip.box.x + clip.box.width);
    }
    if (clip.clipY) {
      top = Math.max(top, clip.box.y);
      bottom = Math.min(bottom, clip.box.y + clip.box.height);
    }
  }
  return right > left && bottom > top
    ? { x: left, y: top, width: right - left, height: bottom - top }
    : null;
}
export type Verdict = { pass: boolean; detail: string };
export type Scrollport = Box & {
  clientWidth: number;
  clientLeft: number;
  overflowY: string;
  gutter: string;
  direction: string;
};
const finite = (b: Box) =>
  [b.x, b.y, b.width, b.height].every(Number.isFinite) &&
  b.width > 0 &&
  b.height > 0;
export const contains = (outer: Box, inner: Box, tolerance = 1) =>
  finite(outer) &&
  finite(inner) &&
  inner.x >= outer.x - tolerance &&
  inner.x + inner.width <= outer.x + outer.width + tolerance &&
  inner.y >= outer.y - tolerance &&
  inner.y + inner.height <= outer.y + outer.height + tolerance;
export const overlaps = (a: Box, b: Box) =>
  Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 1 &&
  Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 1;

export function fullBleed(box: Box, port: Scrollport): Verdict {
  const left = port.x + port.clientLeft;
  return {
    pass:
      finite(box) &&
      finite(port) &&
      port.clientWidth > 0 &&
      ["auto", "scroll"].includes(port.overflowY) &&
      Math.abs(box.x - left) <= 1 &&
      Math.abs(box.width - port.clientWidth) <= 1,
    detail: `x=${box.x}, width=${box.width}; scrollport clientLeft=${port.clientLeft}, clientWidth=${port.clientWidth}, direction=${port.direction}, gutter=${port.gutter}, overflowY=${port.overflowY}`,
  };
}

export type FooterMeasurement = {
  logo: Box;
  brand: Box;
  footer: Box;
  intrinsicRatio: number;
  approvedAsset: boolean;
  visible: boolean;
  clipped: boolean;
  controls: Box[];
  controlsReadable: boolean;
  contrast: number;
  dock: Box | null;
  port: Scrollport;
};
export function compactFooter(m: FooterMeasurement): Verdict {
  const expected = Math.min(290, m.brand.width);
  const ratio = m.logo.width / m.logo.height;
  const pass =
    m.approvedAsset &&
    m.visible &&
    !m.clipped &&
    m.logo.width >= 200 &&
    m.logo.height >= 48 &&
    Math.abs(m.logo.width - expected) <= 1 &&
    m.intrinsicRatio > 0 &&
    Math.abs(ratio / m.intrinsicRatio - 1) <= 0.02 &&
    contains(m.brand, m.logo) &&
    contains(m.footer, m.logo) &&
    m.controls.length > 0 &&
    m.controls.every((c) => !overlaps(c, m.logo)) &&
    m.controlsReadable &&
    m.contrast >= 4.5 &&
    (!m.dock || !overlaps(m.port, m.dock));
  return {
    pass,
    detail: `compact290: actual=${m.logo.width}x${m.logo.height}, expected=${expected}, asset=${m.approvedAsset}, visible=${m.visible}, clipped=${m.clipped}, contrast=${m.contrast.toFixed(2)}, readableControls=${m.controlsReadable}, controls=${m.controls.length}, dockSeparated=${!m.dock || !overlaps(m.port, m.dock)}`,
  };
}

export type ShopMeasurement = {
  primaryCtaPresent: boolean;
  visiblePrices: number;
  kind: string | null;
  mode: string | null;
  box: Box;
  port: Scrollport;
  curatedStructure: boolean;
  bannerStructure: boolean;
  controls: Box[];
};
export function shopGeometry(m: ShopMeasurement): Verdict {
  if (m.kind === "photo-banner") {
    const full = fullBleed(m.box, m.port);
    return {
      pass:
        m.mode === "PHOTO" &&
        m.bannerStructure &&
        !m.curatedStructure &&
        m.primaryCtaPresent &&
        m.visiblePrices > 0 &&
        full.pass &&
        m.controls.length > 0 &&
        m.controls.every((c) => contains(m.box, c)),
      detail: `PHOTO: ${full.detail}; mode=${m.mode}, banner=${m.bannerStructure}, controls=${m.controls.length}, primaryCTA=${m.primaryCtaPresent}, prices=${m.visiblePrices}`,
    };
  }
  if (m.kind === "curated") {
    const width = Math.min(1320, m.port.clientWidth);
    const left =
      m.port.x + m.port.clientLeft + (m.port.clientWidth - width) / 2;
    return {
      pass:
        m.curatedStructure &&
        !m.bannerStructure &&
        m.primaryCtaPresent &&
        m.visiblePrices > 0 &&
        finite(m.box) &&
        Math.abs(m.box.width - width) <= 1 &&
        Math.abs(m.box.x - left) <= 1 &&
        m.controls.length > 0 &&
        m.controls.every((c) => contains(m.box, c)),
      detail: `CURATED: x=${m.box.x} width=${m.box.width}; expected x=${left} width=${width}, structure=${m.curatedStructure}, controls=${m.controls.length}, primaryCTA=${m.primaryCtaPresent}, prices=${m.visiblePrices}`,
    };
  }
  return {
    pass: false,
    detail: `Unrecognised Shop contract: ${m.kind}; mode=${m.mode}`,
  };
}

// DOM collectors run on the unmodified production layout. Geometry evaluation
// is shared with deterministic tests; no boolean computed by a fixture is trusted.
export async function measureLayout(page: Page, selector: string) {
  return page.locator(selector).evaluate((el) => {
    const rect = (e: Element) => {
      const r = e.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    const scroller = el.closest<HTMLElement>(".storefront-scroll");
    if (!scroller) throw Error("Missing production Scrollport");
    const css = getComputedStyle(scroller);
    return {
      box: rect(el),
      port: {
        ...rect(scroller),
        clientWidth: scroller.clientWidth,
        clientLeft: scroller.clientLeft,
        overflowY: css.overflowY,
        gutter: css.scrollbarGutter,
        direction: css.direction,
      },
    };
  });
}
export async function measureHero(page: Page) {
  const m = await measureLayout(page, '[data-moda4="hero"]');
  return fullBleed(m.box, m.port);
}
export async function measureShop(page: Page) {
  const sections = page.locator('[data-moda4="shop-the-look"]');
  if ((await sections.count()) !== 1)
    return {
      pass: false,
      detail: "Expected exactly one configured Shop block",
    };
  const m = await measureLayout(page, '[data-moda4="shop-the-look"]');
  const extra = await sections.evaluate((el) => {
    const snapshot = (node: Element) => {
      const r = node.getBoundingClientRect();
      const box = { x: r.x, y: r.y, width: r.width, height: r.height };
      const clips: Clip[] = [];
      let visible = r.width > 0 && r.height > 0;
      for (let p: Element | null = node; p; p = p.parentElement) {
        const css = getComputedStyle(p);
        visible &&=
          css.display !== "none" &&
          css.visibility !== "hidden" &&
          Number(css.opacity) > 0;
        if (p === el) break;
        if (p === node || !(p instanceof HTMLElement)) continue;
        const clipX = /hidden|clip|auto|scroll/.test(css.overflowX);
        const clipY = /hidden|clip|auto|scroll/.test(css.overflowY);
        if (clipX || clipY) {
          const pr = p.getBoundingClientRect();
          clips.push({
            box: {
              x: pr.x + p.clientLeft,
              y: pr.y + p.clientTop,
              width: p.clientWidth,
              height: p.clientHeight,
            },
            clipX,
            clipY,
          });
        }
      }
      return { box, clips, visible };
    };
    const primary = Array.from(
      el.querySelectorAll(
        ".moda-look-copy [data-moda4-cta], .scene-price-list button, .home-look-commerce .editorial-total button",
      ),
    ).map(snapshot);
    const prices = Array.from(
      el.querySelectorAll(
        ".scene-pin-price bdi, .scene-price-list .moda-price bdi, .home-look-commerce .editorial-piece > p",
      ),
    )
      .filter((node) => /\p{N}/u.test(node.textContent ?? ""))
      .map(snapshot);
    const candidates = Array.from(
      el.querySelectorAll("a,button,input,select"),
    ).map(snapshot);
    return {
      primary,
      prices,
      candidates,
      kind: el.getAttribute("data-moda4-shop-kind"),
      mode: el.getAttribute("data-scene-mode"),
      curatedStructure:
        el.matches("section.home-curated-shop") &&
        !!el.querySelector(".home-experience-heading"),
      bannerStructure:
        el.matches("section.shoppable-scene") &&
        !!el.querySelector(".scene-photo"),
    };
  });
  const painted = (candidate: (typeof extra.candidates)[number]) =>
    candidate.visible ? paintedBox(candidate.box, candidate.clips) : null;
  const controls = extra.candidates.flatMap((c) => {
    const box = painted(c);
    return box ? [box] : [];
  });
  const primaryCtaPresent = extra.primary.some((c) => {
    const box = painted(c);
    return box !== null && contains(box, c.box) && contains(m.box, c.box);
  });
  const visiblePrices = extra.prices.filter((c) => painted(c) !== null).length;
  return shopGeometry({
    ...m,
    ...extra,
    controls,
    primaryCtaPresent,
    visiblePrices,
  });
}
export async function measureFooter(page: Page) {
  const mark = page.locator('[data-moda4="footer-wordmark"]');
  await mark.scrollIntoViewIfNeeded();
  const m = await mark.evaluate((wrapper) => {
    const rect = (e: Element) => {
      const r = e.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    const footer = wrapper.closest<HTMLElement>('[data-moda4="footer"]')!;
    const brand = wrapper.closest<HTMLElement>(".moda-footer-brand")!;
    const logo = wrapper.querySelector<SVGSVGElement>("svg");
    if (!footer || !brand || !logo)
      throw Error("Missing compact footer/approved SVG");
    const scroller = footer.closest<HTMLElement>(".storefront-scroll")!;
    if (!scroller) throw Error("Missing production Scrollport");
    const lc = getComputedStyle(logo),
      pc = getComputedStyle(scroller),
      lr = rect(logo);
    let clipped = false;
    for (let p = logo.parentElement; p; p = p.parentElement) {
      const cs = getComputedStyle(p),
        pr = rect(p);
      if (
        /hidden|clip|auto|scroll/.test(cs.overflowX) &&
        (lr.x < pr.x - 1 || lr.x + lr.width > pr.x + pr.width + 1)
      )
        clipped = true;
      if (
        /hidden|clip|auto|scroll/.test(cs.overflowY) &&
        (lr.y < pr.y - 1 || lr.y + lr.height > pr.y + pr.height + 1)
      )
        clipped = true;
      if (p === scroller) break;
    }
    const vb = logo.viewBox.baseVal,
      bounds = logo.getBBox();
    clipped ||=
      bounds.x < vb.x ||
      bounds.y < vb.y ||
      bounds.x + bounds.width > vb.x + vb.width ||
      bounds.y + bounds.height > vb.y + vb.height;
    const points = [
      [0.1, 0.1],
      [0.9, 0.1],
      [0.5, 0.5],
      [0.1, 0.9],
      [0.9, 0.9],
    ];
    const visible =
      lc.visibility === "visible" &&
      Number(lc.opacity) > 0 &&
      points.every(([x, y]) =>
        wrapper.contains(
          document.elementFromPoint(lr.x + lr.width * x, lr.y + lr.height * y),
        ),
      );
    const controls = Array.from(
      footer.querySelectorAll<HTMLElement>("a,button,summary,select,input"),
    ).filter(
      (e) =>
        e.getBoundingClientRect().width > 0 &&
        e.getBoundingClientRect().height > 0,
    );
    const rgb = (color: string) => {
      const canvas = document.createElement("canvas"),
        c = canvas.getContext("2d")!;
      canvas.width = canvas.height = 1;
      c.fillStyle = color;
      c.fillRect(0, 0, 1, 1);
      return Array.from(c.getImageData(0, 0, 1, 1).data);
    };
    const fg = rgb(lc.color),
      bg = rgb(getComputedStyle(footer).backgroundColor);
    const lum = (rgb: number[]) =>
      rgb
        .slice(0, 3)
        .map((v) => v / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    const blended = fg
        .slice(0, 3)
        .map((v, i) => (v * fg[3]) / 255 + bg[i] * (1 - fg[3] / 255)),
      a = lum(blended),
      b = lum(bg);
    const dock = document.querySelector<HTMLElement>(
      '[data-testid="mobile-bottom-navigation"]',
    );
    return {
      logo: lr,
      brand: rect(brand),
      footer: rect(footer),
      intrinsicRatio: vb.width / vb.height,
      visible,
      clipped,
      paths: Array.from(logo.querySelectorAll("path")).map(
        (p) => p.getAttribute("d") ?? "",
      ),
      assetLabel: logo.getAttribute("aria-label"),
      assetViewBox: logo.getAttribute("viewBox"),
      controls: controls.map(rect),
      controlsReadable: controls.every(
        (e) => parseFloat(getComputedStyle(e).fontSize) >= 12,
      ),
      contrast: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
      dock: dock && dock.getBoundingClientRect().width > 0 ? rect(dock) : null,
      port: {
        ...rect(scroller),
        clientWidth: scroller.clientWidth,
        clientLeft: scroller.clientLeft,
        overflowY: pc.overflowY,
        gutter: pc.scrollbarGutter,
        direction: pc.direction,
      },
    };
  });
  const hash = (paths: string[]) =>
    createHash("sha256").update(paths.join("\n")).digest("hex");
  return compactFooter({
    ...m,
    approvedAsset:
      m.assetLabel === approvedWordmark.label &&
      m.assetViewBox === approvedWordmark.viewBox &&
      m.paths.length === approvedWordmark.pathCount &&
      hash(m.paths) === approvedWordmark.pathsSha256,
  });
}
