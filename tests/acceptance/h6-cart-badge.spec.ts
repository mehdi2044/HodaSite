import { test, expect, type Page } from "@playwright/test";
import { armBadgeDeadline } from "../helpers/badge-deadline";

async function prepare(
  page: Page,
  locale: string,
  market: string,
  lookIndex: number,
) {
  await page.goto(`/${locale}/m/${market}`);
  await expect(page.locator(".moda-privacy-settings")).toBeEnabled();
  const reject = page.getByTestId("consent-reject");
  if (await reject.isVisible()) {
    await reject.click();
    await expect(reject).toBeHidden();
  }
  const choices = page.locator(".home-curated-shop .home-look-tabs button");
  if (await choices.count()) await choices.nth(lookIndex).click();
  const studio = page.locator(".home-look-studio:visible").first();
  await expect(studio.locator(".editorial-piece")).toHaveCount(3);
  for (const piece of await studio.locator(".editorial-piece").all()) {
    const select = piece.locator(".home-look-size-select select");
    const option = select
      .locator("option:not([disabled])")
      .filter({ hasNotText: /^$/ });
    const value = await option.first().getAttribute("value");
    if (!value) throw Error("Missing real purchasable variant");
    await select.selectOption(value);
  }
  const buy = studio.locator(".editorial-total button");
  await expect(buy).toBeEnabled();
  await buy.scrollIntoViewIfNeeded();
  return { studio, buy };
}

// 24 fixed real cases, no retry: 2 profiles × 3 locales × 2 widths × 2 sets.
for (const profile of ["independent", "shared"])
  for (const [locale, market] of [
    ["fa", "IR"],
    ["tr", "TR"],
    ["en", "CA"],
  ])
    for (const width of [390, 1440])
      for (const lookIndex of [0, 1]) {
        test(`badge ${profile} ${locale} ${width} set${lookIndex}`, async ({
          page,
          context,
        }, info) => {
          await page.setViewportSize({
            width,
            height: width === 390 ? 844 : 900,
          });
          const caseId = `badge-${profile}-${locale}-${width}-${lookIndex}`;
          await page.setExtraHTTPHeaders({ "x-qa-case": caseId });
          const failures: string[] = [];
          page.on("pageerror", (e) => failures.push(e.message));
          let { studio, buy } = await prepare(page, locale, market, lookIndex);
          let other: Page | undefined;
          if (profile === "shared") {
            await studio
              .locator(".editorial-piece")
              .first()
              .locator("button")
              .last()
              .click();
            await expect(
              page.locator(".storefront-cart-toggle bdi"),
            ).toHaveText("1");
            ({ studio, buy } = await prepare(page, locale, market, lookIndex));
            other = await context.newPage();
            await other.goto(`/${locale}/m/${market}`);
            await expect(
              other.locator(".storefront-cart-toggle bdi"),
            ).toHaveText("1");
            await page.bringToFront();
          }
          // Start the observer before the click, without blocking evaluate on it.
          await page.evaluate(armBadgeDeadline, "3");
          await buy.click();
          const verdict = await page.evaluate(
            () =>
              (
                window as typeof window & {
                  badgeVerdict: Promise<{
                    pass: boolean;
                    clickMs: number;
                    domMs: number | null;
                  }>;
                }
              ).badgeVerdict,
          );
          await info.attach("badge-deadline", {
            body: JSON.stringify({
              caseId,
              deadlineMs: 5000,
              retries: 0,
              ...verdict,
            }),
            contentType: "application/json",
          });
          expect(verdict.pass, JSON.stringify(verdict)).toBe(true);
          if (other)
            await expect(
              other.locator(".storefront-cart-toggle bdi"),
            ).toHaveText("3");
          await page.reload();
          await expect(page.locator(".storefront-cart-toggle bdi")).toHaveText(
            "3",
          );
          await page.goto(`/${locale}/cart?market=${market}`);
          const quantities = page.locator(
            'main input[name="quantity"][type="number"]',
          );
          await expect(quantities).toHaveCount(3);
          for (const input of await quantities.all())
            await expect(input).toHaveValue("1");
          await page.goto(`/${locale}/checkout?market=${market}`);
          await expect(page.locator('form [name="firstName"]')).toBeVisible();
          // No order creation or payment submission.
          expect(failures).toEqual([]);
        });
      }
