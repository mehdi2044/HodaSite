import { expect, type Page } from "@playwright/test";

/** Measure top-of-page geometry after Playwright has scrolled a control into view. */
export async function resetStorefrontScroll(page: Page) {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.querySelector(".storefront-scroll")?.scrollTo(0, 0);
  });
  await expect
    .poll(() =>
      page.evaluate(() => ({
        window: window.scrollY,
        storefront: document.querySelector(".storefront-scroll")?.scrollTop,
      })),
    )
    .toEqual({ window: 0, storefront: 0 });
}
