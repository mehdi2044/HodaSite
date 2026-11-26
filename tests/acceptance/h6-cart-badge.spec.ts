import { test, expect, type Page } from "@playwright/test";
import { armBadgeDeadline } from "../helpers/badge-deadline";
import {
  cartBadgeSchema,
  type CartBadgeSnapshot,
} from "../../src/modules/cart/badge-contract";

// SQL relation order is not an identity contract: an updated row can move after
// a reload, and two tabs can receive different orders of the same cart lines.
function cartVariantForm(page: Page, variantId: string) {
  expect(variantId).toMatch(/^[A-Za-z0-9_-]+$/);
  return page.locator("main .shop-cart-controls").filter({
    has: page.locator(`input[name="variantId"][value="${variantId}"]`),
  });
}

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
    const option = select.locator('option:not([disabled]):not([value=""])');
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

test("stale readable display cookie hydrates without React mismatch", async ({
  page,
  context,
}) => {
  const origin = process.env.H6_BADGE_APP_URL!;
  await context.addCookies([
    { name: "hoda.cart.badge", value: "a".repeat(64), url: origin },
  ]);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/fa/m/IR");
  await expect(page.locator(".storefront-cart-toggle")).toBeEnabled();
  await expect(page.locator(".storefront-cart-toggle bdi")).toHaveText("0");
  expect(errors).toEqual([]);
});

test("real update, removal, failed mutation, refresh and idempotent re-add", async ({
  page,
}) => {
  const { buy } = await prepare(page, "en", "CA", 0);
  await buy.click();
  await expect(page.locator(".storefront-cart-toggle bdi")).toHaveText("3");
  await page.goto("/en/cart?market=CA");
  const first = page.locator("main .shop-cart-controls").first();
  const variantId = await first.locator('input[name="variantId"]').inputValue();
  await first.locator('input[name="quantity"]').fill("2");
  await first.getByRole("button").click();
  await expect(page.locator(".storefront-cart-toggle bdi")).toHaveText("4");
  // Start the negative case after the successful update's RSC has settled.
  await page.reload();
  await expect(page.locator(".storefront-cart-toggle bdi")).toHaveText("4");
  // Real server failure: send an unavailable variant, not a controlled-input edit.
  const invalid = cartVariantForm(page, variantId);
  await expect(invalid.locator('input[name="quantity"]')).toHaveValue("2");
  await invalid.evaluate((form) => {
    form.addEventListener(
      "formdata",
      (event) => {
        (event as FormDataEvent).formData.set(
          "variantId",
          "unavailable-negative-fixture",
        );
      },
      { once: true },
    );
  });
  const invalidRequest = page.waitForRequest(
    (request) =>
      request.method() === "POST" &&
      Boolean(request.postData()?.includes("unavailable-negative-fixture")),
  );
  await invalid.getByRole("button").click();
  await invalidRequest;
  await expect(invalid.getByRole("alert")).toBeVisible();
  await expect(page.locator(".storefront-cart-toggle bdi")).toHaveText("4");
  await page.reload();
  await expect(page.locator(".storefront-cart-toggle bdi")).toHaveText("4");
  await page
    .locator("main .shop-cart-item")
    .filter({
      has: page.locator(`input[name="variantId"][value="${variantId}"]`),
    })
    .locator(".shop-remove")
    .click();
  await expect(page.locator(".storefront-cart-toggle bdi")).toHaveText("2");
  const again = await prepare(page, "en", "CA", 0);
  await again.buy.click();
  await expect(page.locator(".storefront-cart-toggle bdi")).toHaveText("3");
  await expect(again.buy).toBeEnabled();
  await again.buy.click();
  await expect(page.locator(".storefront-cart-toggle bdi")).toHaveText("3");
});

test("two tabs: a delayed old action and RSC cannot overwrite a newer commit", async ({
  page,
  context,
}, info) => {
  const { buy } = await prepare(page, "en", "CA", 0);
  await buy.click();
  await expect(page.locator(".storefront-cart-toggle bdi")).toHaveText("3");
  await page.goto("/en/cart?market=CA");
  const variantId = await page
    .locator('main .shop-cart-controls input[name="variantId"]')
    .first()
    .inputValue();
  const other = await context.newPage();
  await other.goto("/en/cart?market=CA");
  await expect(other.locator(".storefront-cart-toggle bdi")).toHaveText("3");
  let release!: () => void, received!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const responseReceived = new Promise<void>((resolve) => {
    received = resolve;
  });
  let intercept = true;
  await page.route("**/*", async (route) => {
    if (
      intercept &&
      route.request().method() === "POST" &&
      route.request().headers()["next-action"] &&
      route.request().headers()["content-type"]?.includes("multipart/form-data")
    ) {
      intercept = false;
      const response = await route.fetch();
      received();
      await held;
      await route.fulfill({ response });
    } else await route.continue();
  });
  const oldForm = cartVariantForm(page, variantId);
  const newForm = cartVariantForm(other, variantId);
  await oldForm.locator('input[name="quantity"]').fill("2");
  await newForm.locator('input[name="quantity"]').fill("3");
  try {
    await oldForm.getByRole("button").click();
    await responseReceived; // Actual server response proves the earlier transaction ended.
    await newForm.getByRole("button").click();
    await expect(other.locator(".storefront-cart-toggle bdi")).toHaveText("5");
    // Broadcast invalidation causes an authorized read in the waiting tab.
    await expect(page.locator(".storefront-cart-toggle bdi")).toHaveText("5");
  } finally {
    release();
  }
  await expect(oldForm.locator("fieldset")).toBeEnabled();
  await expect(page.locator(".storefront-cart-toggle bdi")).toHaveText("5");
  await page.reload();
  await expect(page.locator(".storefront-cart-toggle bdi")).toHaveText("5");
  await expect(
    cartVariantForm(page, variantId).locator('input[name="quantity"]'),
  ).toHaveValue("3");
  await info.attach("out-of-order-proof", {
    body: "Native old action response held after completion; later real commit became visible in both tabs before old action/RSC release. Refresh verified quantity3 +1 +1.",
    contentType: "text/plain",
  });
});

test("newer committed read updates badge while recovery RSC remains held", async ({
  page,
  context,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { buy } = await prepare(page, "en", "CA", 0);
  await buy.click();
  await expect(page.locator(".storefront-cart-toggle bdi")).toHaveText("3");
  await page.goto("/en/cart?market=CA");
  const variantId = await page
    .locator('main .shop-cart-controls input[name="variantId"]')
    .first()
    .inputValue();
  const other = await context.newPage();
  await other.setViewportSize({ width: 390, height: 844 });
  await other.goto("/en/cart?market=CA");
  await expect(other.locator(".storefront-cart-toggle")).toBeEnabled();
  await expect(other.locator(".storefront-cart-toggle bdi")).toHaveText("3");
  await cartVariantForm(page, variantId)
    .locator('input[name="quantity"]')
    .fill("2");
  await cartVariantForm(other, variantId)
    .locator('input[name="quantity"]')
    .fill("3");

  let releaseAction!: () => void,
    releaseRead!: () => void,
    releaseRsc!: () => void;
  const actionGate = new Promise<void>((resolve) => {
    releaseAction = resolve;
  });
  const readGate = new Promise<void>((resolve) => {
    releaseRead = resolve;
  });
  const rscGate = new Promise<void>((resolve) => {
    releaseRsc = resolve;
  });
  let interceptAction = true,
    actionHeld = false,
    readDelivered = false;
  let readsStarted = 0,
    heldReadSequence = 0,
    rscHeld = 0;
  let nativeRead: CartBadgeSnapshot | undefined;
  const events: {
    event: string;
    at: number;
    revision?: number;
    quantity?: number;
  }[] = [];
  const mark = (
    event: string,
    data: { revision?: number; quantity?: number } = {},
  ) => events.push({ event, at: Date.now(), ...data });
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (
      interceptAction &&
      request.method() === "POST" &&
      request.headers()["next-action"] &&
      request.headers()["content-type"]?.includes("multipart/form-data")
    ) {
      interceptAction = false;
      const response = await route.fetch();
      await response.body();
      expect(response.status()).toBe(200);
      actionHeld = true;
      mark("older-native-action-complete");
      await actionGate;
      await route.fulfill({ response });
    } else if (
      request.method() === "GET" &&
      request.url().includes("/api/cart/badge?")
    ) {
      const sequence = ++readsStarted;
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      const value = cartBadgeSchema.parse(await response.json());
      if (value.totalQuantity === 5 && !nativeRead) {
        nativeRead = value;
        heldReadSequence = sequence;
        mark("newer-authorized-read-complete", {
          revision: value.revision,
          quantity: value.totalQuantity,
        });
        await readGate;
        await route.fulfill({ response });
        readDelivered = true;
        mark("newer-read-delivered");
      } else if (value.totalQuantity === 5) {
        await route.fulfill({ response });
      } else {
        // Controlled earlier-read abort, never a fabricated response/count.
        await route.abort();
      }
    } else if (request.method() === "GET" && request.headers().rsc === "1") {
      rscHeld++;
      mark("recovery-flight-held");
      const response = await route.fetch();
      await rscGate;
      await route.fulfill({ response });
    } else await route.continue();
  });
  try {
    await cartVariantForm(page, variantId).getByRole("button").click();
    await expect.poll(() => actionHeld).toBe(true);
    await cartVariantForm(other, variantId).getByRole("button").click();
    await expect(other.locator(".storefront-cart-toggle bdi")).toHaveText("5");
    await expect.poll(() => Boolean(nativeRead)).toBe(true);
    await expect(page.locator(".storefront-cart-toggle bdi")).toHaveText("3");
    releaseAction();
    await expect(page.locator(".storefront-cart-toggle bdi")).toHaveText("4");
    expect(nativeRead!.scope).toBe(
      await page
        .locator(".storefront-cart-toggle")
        .getAttribute("data-cart-scope"),
    );
    const revision = await page
      .locator(".storefront-cart-toggle")
      .getAttribute("data-cart-revision");
    expect(revision).toMatch(/^\d+$/);
    expect(nativeRead!.revision).toBeGreaterThan(Number(revision));
    expect(readsStarted).toBe(heldReadSequence);
    mark("older-snapshot-visible", { revision: Number(revision), quantity: 4 });
    releaseRead();
    await expect.poll(() => readDelivered).toBe(true);
    await expect(page.locator(".storefront-cart-toggle bdi")).toHaveText("5", {
      timeout: 5000,
    });
    expect(readsStarted).toBe(heldReadSequence);
    await expect.poll(() => rscHeld).toBeGreaterThan(0);
    mark("newer-read-visible-before-recovery", { quantity: 5 });
  } finally {
    releaseAction();
    releaseRead();
    releaseRsc();
    await page.unrouteAll({ behavior: "wait" });
    await info.attach("native-read-action-rsc-order", {
      body: JSON.stringify({
        deadlineMs: 5000,
        retries: 0,
        readsStarted,
        heldReadSequence,
        rscHeld,
        events,
      }),
      contentType: "application/json",
    });
  }
  await page.reload();
  await expect(page.locator(".storefront-cart-toggle bdi")).toHaveText("5");
  await expect(
    cartVariantForm(page, variantId).locator('input[name="quantity"]'),
  ).toHaveValue("3");
});

test("market navigation replaces display context without losing the real cart", async ({
  page,
}) => {
  const { buy } = await prepare(page, "fa", "IR", 0);
  await buy.click();
  await expect(page.locator(".storefront-cart-toggle bdi")).toHaveText("3");
  const scope = await page
    .locator(".storefront-cart-toggle")
    .getAttribute("data-cart-scope");
  const select = page
    .getByRole("combobox")
    .filter({ has: page.locator('option[value="TR"]') })
    .first();
  await select.selectOption("TR");
  await expect(page).toHaveURL(/\/m\/TR/);
  await expect(page.locator(".storefront-cart-toggle bdi")).toHaveText("3");
  expect(
    await page
      .locator(".storefront-cart-toggle")
      .getAttribute("data-cart-scope"),
  ).not.toBe(scope);
  await page.reload();
  await expect(page.locator(".storefront-cart-toggle bdi")).toHaveText("3");
});
