import { test, expect, type Page, type Locator } from "@playwright/test";
import {
  measureHero,
  measureShop,
  measureFooter,
  measureLayout,
} from "../fidelity/contracts-v2";
const locales = [
  ["fa", "IR"],
  ["tr", "TR"],
  ["en", "CA"],
] as const;
async function hit(control: Locator) {
  await control.scrollIntoViewIfNeeded();
  await expect(control).toBeVisible();
  expect(
    await control.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(
        document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
      );
    }),
  ).toBe(true);
  await control.click({ trial: true });
}
async function open(page: Page, locale: string, market: string, width: number) {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/${locale}/m/${market}`);
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator(".storefront-app")).toHaveAttribute(
    "dir",
    locale === "fa" ? "rtl" : "ltr",
  );
}
async function decision(page: Page) {
  return page.evaluate(() =>
    Object.entries(localStorage)
      .filter(([k]) => k.startsWith("consent:"))
      .map(([, v]) => (JSON.parse(v) as { accepted: boolean }).accepted),
  );
}
for (const [locale, market] of locales)
  for (const width of [390, 1440]) {
    test(`${locale}/${width}: real G3/H1/H11, footer links, consent and PWA`, async ({
      page,
    }, info) => {
      await open(page, locale, market, width);
      const hero = await measureHero(page);
      expect(hero, hero.detail).toMatchObject({ pass: true });
      const shop = await measureShop(page);
      expect(shop, shop.detail).toMatchObject({ pass: true });
      const expected = process.env.FIDELITY_EXPECT_SHOP;
      if (!expected)
        throw Error("Explicit seed/v32 Shop fixture kind required");
      await expect(
        page.locator('[data-moda4="shop-the-look"]'),
      ).toHaveAttribute("data-moda4-shop-kind", expected);
      const geometry = await measureLayout(page, '[data-moda4="hero"]');
      await info.attach("native-scrollport", {
        body: JSON.stringify(geometry),
        contentType: "application/json",
      });
      const measured = await measureFooter(page);
      expect(measured, measured.detail).toMatchObject({ pass: true });
      const footer = page.locator("footer.moda-footer"),
        guide = footer.locator(".pwa-install-help");
      await hit(guide.locator("summary"));
      await guide.locator("summary").focus();
      await page.keyboard.press("Enter");
      await expect(guide).toHaveAttribute("open", "");
      await expect(guide.locator("h3")).toHaveCount(2);
      await guide.locator("summary").focus();
      await page.keyboard.press("Space");
      await expect(guide).not.toHaveAttribute("open", "");
      await expect(footer.locator(".pwa-install-prompt")).toHaveCount(0);
      const reject = footer.getByTestId("consent-reject");
      await hit(reject);
      await reject.click();
      expect(await decision(page)).toEqual([false]);
      await page.reload();
      await expect(footer.locator(".moda-consent-panel")).toHaveCount(0);
      expect(await decision(page)).toEqual([false]);
      const settings = footer.locator(".moda-privacy-settings");
      await hit(settings);
      await settings.click();
      const accept = footer.locator(".moda-consent-choice").last();
      await hit(accept);
      await accept.click();
      expect(await decision(page)).toEqual([true]);
      await page.reload();
      await expect(footer.locator(".moda-consent-panel")).toHaveCount(0);
      expect(await decision(page)).toEqual([true]);
      await settings.click();
      await reject.click();
      expect(await decision(page)).toEqual([false]);
      const links = footer.locator("nav a");
      expect(await links.count()).toBeGreaterThan(0);
      const destinations = new Set<string>();
      for (const link of await links.all()) {
        await hit(link);
        const href = await link.getAttribute("href");
        expect(href).toBeTruthy();
        if (href?.startsWith("/") && !href.includes("#")) {
          destinations.add(href);
        }
      }
      // Requests are independent of the per-control hit tests. Bound concurrency
      // at two and deduplicate URLs while retaining every DOM/control check.
      const urls = [...destinations];
      for (let i = 0; i < urls.length; i += 2) {
        await Promise.all(
          urls.slice(i, i + 2).map(async (href) => {
            const response = await page.request.get(href);
            expect(response.status(), href).toBe(200);
          }),
        );
      }
      await page.screenshot({ path: info.outputPath("footer-viewport.png") });
    });
    test(`${locale}/${width}: real Hero violations fail`, async ({ page }) => {
      await open(page, locale, market, width);
      const hero = page.locator('[data-moda4="hero"]'),
        port = page.locator(".storefront-scroll");
      const original = await hero.getAttribute("style");
      await hero.evaluate((el) => {
        const h = el as HTMLElement;
        h.style.width = "calc(100% - 30px)";
        h.style.marginInline = "15px";
      });
      expect((await measureHero(page)).pass).toBe(false);
      await hero.evaluate(
        (el, style) =>
          style === null
            ? el.removeAttribute("style")
            : el.setAttribute("style", style),
        original,
      );
      const portStyle = await port.getAttribute("style");
      await port.evaluate(
        (el) => ((el as HTMLElement).style.overflowY = "hidden"),
      );
      expect((await measureHero(page)).pass).toBe(false);
      await port.evaluate(
        (el, style) =>
          style === null
            ? el.removeAttribute("style")
            : el.setAttribute("style", style),
        portStyle,
      );
      expect((await measureHero(page)).pass).toBe(true);
    });
    test(`${locale}/${width}: real Footer clipping, replacement and occlusion fail`, async ({
      page,
    }) => {
      await open(page, locale, market, width);
      expect((await measureFooter(page)).pass).toBe(true);
      const mark = page.locator('[data-moda4="footer-wordmark"]'),
        original = await mark.getAttribute("style");
      await mark.evaluate((el) => {
        const h = el as HTMLElement;
        h.style.height = "10px";
        h.style.overflow = "hidden";
      });
      expect((await measureFooter(page)).pass).toBe(false);
      await mark.evaluate(
        (el, s) =>
          s === null
            ? el.removeAttribute("style")
            : el.setAttribute("style", s),
        original,
      );
      const svg = mark.locator("svg"),
        label = await svg.getAttribute("aria-label");
      await svg.evaluate((el) =>
        el.setAttribute("aria-label", "Unapproved replacement"),
      );
      expect((await measureFooter(page)).pass).toBe(false);
      await svg.evaluate((el, v) => el.setAttribute("aria-label", v!), label);
      await measureFooter(page);
      await mark.evaluate((el) => {
        const r = el.getBoundingClientRect(),
          cover = document.createElement("div");
        cover.id = "contract-negative-cover";
        Object.assign(cover.style, {
          position: "fixed",
          left: r.x + "px",
          top: r.y + "px",
          width: r.width + "px",
          height: r.height + "px",
          background: "black",
          zIndex: "2147483647",
        });
        document.body.append(cover);
      });
      expect((await measureFooter(page)).pass).toBe(false);
      await page
        .locator("#contract-negative-cover")
        .evaluate((el) => el.remove());
      expect((await measureFooter(page)).pass).toBe(true);
    });
    test(`${locale}/${width}: real Shop misclassification and wrong geometry fail`, async ({
      page,
    }) => {
      await open(page, locale, market, width);
      const shop = page.locator('[data-moda4="shop-the-look"]'),
        kind = await shop.getAttribute("data-moda4-shop-kind");
      expect((await measureShop(page)).pass).toBe(true);
      if (kind === "curated") {
        const tabs = shop.locator(".home-look-tabs button");
        for (const tab of await tabs.all()) {
          await hit(tab);
          await tab.focus();
          await page.keyboard.press("Enter");
          await expect(tab).toHaveAttribute("aria-pressed", "true");
          expect((await measureShop(page)).pass).toBe(true);
        }
        await tabs.first().click();
        const sizes = shop.locator(
          ".home-look-studio:visible .home-look-size-select select",
        );
        expect(await sizes.count()).toBeGreaterThan(0);
        for (const size of await sizes.all()) {
          await hit(size);
          await size.focus();
          await expect(size).toBeFocused();
        }
        const primary = shop.locator(
          ".home-look-studio:visible .editorial-total button",
        );
        const styles = await primary.evaluateAll((nodes) =>
          nodes.map((el) => el.getAttribute("style")),
        );
        await primary.evaluateAll((nodes) =>
          nodes.forEach(
            (el) =>
              ((el as HTMLElement).style.transform = "translateX(1000px)"),
          ),
        );
        expect((await measureShop(page)).pass).toBe(false);
        await primary.evaluateAll(
          (nodes, original) =>
            nodes.forEach((el, i) =>
              original[i] === null
                ? el.removeAttribute("style")
                : el.setAttribute("style", original[i]!),
            ),
          styles,
        );
        expect((await measureShop(page)).pass).toBe(true);
      }
      for (const selector of [
        ".moda-look-copy [data-moda4-cta], .scene-price-list button, .home-look-commerce .editorial-total button",
        ".scene-pin-price bdi, .scene-price-list .moda-price bdi, .home-look-commerce .editorial-piece > p",
      ]) {
        const nodes = shop.locator(selector),
          styles = await nodes.evaluateAll((elements) =>
            elements.map((el) => el.getAttribute("style")),
          );
        await nodes.evaluateAll((elements) =>
          elements.forEach((el) =>
            (el as HTMLElement).style.setProperty(
              "display",
              "none",
              "important",
            ),
          ),
        );
        expect((await measureShop(page)).pass).toBe(false);
        await nodes.evaluateAll(
          (elements, original) =>
            elements.forEach((el, i) =>
              original[i] === null
                ? el.removeAttribute("style")
                : el.setAttribute("style", original[i]!),
            ),
          styles,
        );
        expect((await measureShop(page)).pass).toBe(true);
      }
      await shop.evaluate(
        (el, k) =>
          el.setAttribute(
            "data-moda4-shop-kind",
            k === "curated" ? "photo-banner" : "curated",
          ),
        kind,
      );
      expect((await measureShop(page)).pass).toBe(false);
      await shop.evaluate(
        (el, k) => el.setAttribute("data-moda4-shop-kind", k!),
        kind,
      );
      const original = await shop.getAttribute("style");
      await shop.evaluate((el) => {
        const h = el as HTMLElement;
        h.style.width = "240px";
        h.style.maxWidth = "240px";
      });
      expect((await measureShop(page)).pass).toBe(false);
      await shop.evaluate(
        (el, s) =>
          s === null
            ? el.removeAttribute("style")
            : el.setAttribute("style", s),
        original,
      );
      expect((await measureShop(page)).pass).toBe(true);
    });
  }
