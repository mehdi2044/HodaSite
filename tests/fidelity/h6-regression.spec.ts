import { test, expect } from "@playwright/test";
import { measureH6, PHOTO_ORDER } from "./h6-contract";
const app = process.env.MODA4_APP_URL;
for (const [locale, market] of [
  ["fa", "IR"],
  ["tr", "TR"],
  ["en", "CA"],
])
  for (const width of [390, 1440]) {
    test(`H6 Curated positive and real DOM negatives ${locale} ${width}`, async ({
      page,
    }) => {
      test.skip(!app, "Explicit isolated preview required");
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.goto(`${app}/${locale}/m/${market}`);
      await expect(page.locator(".moda-live-homepage")).toHaveAttribute(
        "data-home-fidelity-profile",
        "H6-CURATED-1",
      );
      await page.locator('[data-moda4="services"]').scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready);
      expect(await measureH6(page)).toMatchObject({
        pass: true,
        contractVersion: "H6-CURATED-1",
      });
      const mutations = [
        "missing",
        "duplicate",
        "reordered",
        "wrong-selector",
        "wrong-profile",
        "hidden",
        "visual-reorder",
      ];
      for (const mutation of mutations) {
        const restore = await page.evaluate((kind) => {
          const root = document.querySelector(".moda-live-homepage")!;
          const saved = root.innerHTML;
          const shop = root.querySelector<HTMLElement>(
            '[data-moda4="shop-the-look"]',
          )!;
          if (kind === "missing") shop.remove();
          if (kind === "duplicate") shop.after(shop.cloneNode(true));
          if (kind === "reordered")
            root.querySelector('[data-moda4="new-in"]')!.after(shop);
          if (kind === "wrong-selector")
            shop.classList.remove("home-curated-shop");
          if (kind === "wrong-profile")
            root.setAttribute("data-home-fidelity-profile", "H6-PHOTO-1");
          if (kind === "hidden") shop.style.display = "none";
          if (kind === "visual-reorder")
            shop.style.transform = "translateY(-2000px)";
          return saved;
        }, mutation);
        // These are deliberately broken DOM fixtures, never acceptance images.
        expect((await measureH6(page)).pass, mutation).toBe(false);
        await page.evaluate((saved) => {
          const root = document.querySelector(".moda-live-homepage")!;
          root.innerHTML = saved;
          root.setAttribute("data-home-fidelity-profile", "H6-CURATED-1");
        }, restore);
      }
    });
    test(`historical PHOTO order remains executable ${locale} ${width}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.setContent(
        `<html dir="${locale === "fa" ? "rtl" : "ltr"}"><body><div class="moda-live-homepage" data-home-fidelity-profile="H6-PHOTO-1">${PHOTO_ORDER.map((id) => `<section data-moda4="${id}" ${id === "shop-the-look" ? 'data-moda4-shop-kind="photo-banner" data-scene-mode="PHOTO"' : ""} style="height:40px">${id}</section>`).join("")}</div></body></html>`,
      );
      expect(await measureH6(page)).toMatchObject({
        pass: true,
        contractVersion: "H6-PHOTO-1",
      });
      await page.locator('[data-moda4="shop-the-look"]').evaluate((el) => {
        el.setAttribute("data-scene-mode", "LAYERS");
      });
      expect((await measureH6(page)).pass).toBe(false);
    });
  }
