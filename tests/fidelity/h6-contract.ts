import type { Page } from "@playwright/test";

export const H6_CURATED_VERSION = "H6-CURATED-1";
export const H6_PHOTO_VERSION = "H6-PHOTO-1";
export const CURATED_ORDER = [
  "hero",
  "bands",
  "worlds-prism",
  "editorial-spotlight",
  "shop-the-look",
  "new-in",
  "fitting-ad",
  "lookbook",
  "kids-world",
  "services",
];
export const PHOTO_ORDER = [
  "hero",
  "bands",
  "worlds-prism",
  "new-in",
  "fitting-ad",
  "shop-the-look",
  "lookbook",
  "kids-world",
  "services",
];

export async function measureH6(page: Page) {
  return page.evaluate(
    ({ curated, photo }) => {
      const roots = document.querySelectorAll(".moda-live-homepage");
      const root = roots[0];
      const version =
        root?.getAttribute("data-home-fidelity-profile") ?? "INVALID";
      const isCurated = version === "H6-CURATED-1";
      const order = isCurated ? curated : photo;
      const fail = (detail: string) => ({
        pass: false,
        detail,
        contractVersion: version,
      });
      if (
        roots.length !== 1 ||
        !["H6-CURATED-1", "H6-PHOTO-1"].includes(version)
      )
        return fail("missing, duplicate or invalid CMS profile");
      const shop = root.querySelectorAll('[data-moda4="shop-the-look"]');
      if (
        shop.length !== 1 ||
        !shop[0].matches(
          isCurated
            ? '.home-curated-shop[data-moda4-shop-kind="curated"]'
            : '[data-moda4-shop-kind="photo-banner"][data-scene-mode="PHOTO"]',
        )
      )
        return fail("Shop selector/kind contradicts CMS profile");
      const elements: Element[] = [];
      for (const name of order) {
        const candidates = root.querySelectorAll(`[data-moda4="${name}"]`);
        if (candidates.length !== 1)
          return fail(`${name}: expected one, got ${candidates.length}`);
        const el = candidates[0],
          box = el.getBoundingClientRect(),
          style = getComputedStyle(el);
        if (
          box.width <= 0 ||
          box.height <= 0 ||
          style.visibility !== "visible" ||
          style.display === "none" ||
          Number(style.opacity) === 0
        )
          return fail(`${name}: hidden/empty`);
        elements.push(el);
      }
      for (let i = 1; i < elements.length; i++) {
        if (
          !(
            elements[i - 1].compareDocumentPosition(elements[i]) &
            Node.DOCUMENT_POSITION_FOLLOWING
          )
        )
          return fail(`${order[i]}: DOM order`);
        if (
          elements[i].getBoundingClientRect().top + 1 <
          elements[i - 1].getBoundingClientRect().bottom
        )
          return fail(`${order[i]}: visual order/overlap`);
      }
      return {
        pass: true,
        detail: order.join(" → "),
        contractVersion: version,
      };
    },
    { curated: CURATED_ORDER, photo: PHOTO_ORDER },
  );
}
