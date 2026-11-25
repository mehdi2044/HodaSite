import { test, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { measureFooter, measureHero } from "../fidelity/contracts-v2";
import { captureFullStorefront } from "../helpers/full-storefront-capture";
for (const [locale, market] of [
  ["fa", "IR"],
  ["tr", "TR"],
  ["en", "CA"],
] as const)
  for (const width of [390, 1440]) {
    test(`${locale}/${width}: matching full-content capture`, async ({
      page,
    }, info) => {
      const output = process.env.FIDELITY_CAPTURE_DIR,
        phase = process.env.FIDELITY_CAPTURE_PHASE;
      if (!output || !["before", "after"].includes(phase ?? ""))
        throw Error("Explicit isolated capture destination/phase required");
      await mkdir(output, { recursive: true });
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      const route = `/${locale}/m/${market}`;
      await page.goto(route);
      await page.evaluate(() => document.fonts.ready);
      const footer = await measureFooter(page),
        hero = await measureHero(page);
      await info.attach("real-geometry", {
        body: JSON.stringify({ footer, hero }),
        contentType: "application/json",
      });
      expect(footer, footer.detail).toMatchObject({ pass: true });
      expect(hero, hero.detail).toMatchObject({ pass: true });
      const reject = page.getByTestId("consent-reject");
      if (await reject.isVisible()) await reject.click();
      await page
        .locator(".storefront-scroll")
        .evaluate((el) => el.scrollTo({ top: 0, behavior: "instant" }));
      const filename = path.join(output, `${locale}-${width}.png`);
      await captureFullStorefront(page, filename);
      await writeFile(
        filename + ".conditions.json",
        JSON.stringify(
          {
            phase,
            route,
            locale,
            market,
            viewport: page.viewportSize(),
            scrollTop: 0,
            reducedMotion: true,
            dataProfile: process.env.FIDELITY_DATA_PROFILE,
            sourceSha: process.env.FIDELITY_SOURCE_SHA,
            buildId: process.env.FIDELITY_BUILD_ID,
          },
          null,
          2,
        ),
      );
    });
  }
