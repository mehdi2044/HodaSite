import {
  test,
  expect,
  type BrowserContext,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { PrismaClient, type Customer } from "@prisma/client";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { encode } from "next-auth/jwt";
import { cartBadgeSchema } from "../../src/modules/cart/badge-contract";

const base = process.env.CART_IDENTITY_APP_URL!;
const url = process.env.CART_IDENTITY_DATABASE_URL!;
if (!new URL(url).pathname.endsWith("_test"))
  throw Error("Independent test DB required");
const secret = process.env.CART_IDENTITY_AUTH_SECRET!;
if (!secret) throw Error("Explicit isolated auth secret required");
const db = new PrismaClient({ datasources: { db: { url } } });
const badge = (page: Page) => page.locator(".storefront-cart-toggle bdi");
test.afterAll(() => db.$disconnect());

type IdentityEvent = {
  page?: string;
  event: string;
  at: number;
  text?: string | null;
  busy?: boolean;
  rows?: number;
  persisted?: boolean;
  signal?: unknown;
  names?: string[];
  quantity?: number;
  status?: number;
};
async function observe(context: BrowserContext, info: TestInfo) {
  const events: IdentityEvent[] = [],
    work = new Set<Promise<void>>();
  const mark = (event: string) => events.push({ event, at: Date.now() });
  const ids = new WeakMap<Page, string>();
  let sequence = 0;
  const id = (page: Page) => {
    if (!ids.has(page)) ids.set(page, `tab-${++sequence}`);
    return ids.get(page)!;
  };
  context.pages().forEach(id);
  await context.exposeBinding(
    "__cartIdentityQA",
    (source, event: IdentityEvent) => {
      events.push({ ...event, page: id(source.page) });
    },
  );
  await context.addInitScript(() => {
    const send = (event: Record<string, unknown>) => {
      void (
        window as typeof window & {
          __cartIdentityQA: (e: Record<string, unknown>) => Promise<void>;
        }
      )
        .__cartIdentityQA({ at: Date.now(), ...event })
        .catch(() => {});
    };
    let previous = "";
    const sample = () => {
      const button = document.querySelector(".storefront-cart-toggle"),
        drawer = document.querySelector(".moda-cart-drawer");
      if (!button) return;
      const state = {
        text: button.querySelector("bdi")?.textContent,
        busy: button.getAttribute("aria-busy") === "true",
        rows: drawer?.querySelectorAll(".moda-drawer-item").length ?? 0,
      };
      const serialized = JSON.stringify(state);
      if (serialized !== previous) {
        previous = serialized;
        send({ event: "dom", ...state });
      }
    };
    new MutationObserver(sample).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["aria-busy", "data-cart-revision"],
    });
    addEventListener("pageshow", (event) => {
      send({ event: "pageshow", persisted: event.persisted });
      sample();
    });
    addEventListener("pagehide", (event) =>
      send({ event: "pagehide", persisted: event.persisted }),
    );
    const store = (window as typeof window & { cookieStore?: EventTarget })
      .cookieStore;
    store?.addEventListener("change", (event) => {
      const e = event as Event & {
        changed?: { name: string }[];
        deleted?: { name: string }[];
      };
      send({
        event: "cookie-change",
        names: [...(e.changed ?? []), ...(e.deleted ?? [])].map((c) => c.name),
      });
    });
    const Native = window.BroadcastChannel;
    if (Native)
      window.BroadcastChannel = class extends Native {
        postMessage(message: unknown) {
          if (this.name === "hoda-cart-invalidation-v1")
            send({ event: "signal", signal: message });
          super.postMessage(message);
        }
      };
  });
  const listen = (page: Page) =>
    page.on("response", (response) => {
      if (!new URL(response.url()).pathname.startsWith("/api/cart/badge"))
        return;
      const task = (async () => {
        events.push({
          event: "get.headers",
          at: Date.now(),
          page: id(page),
          status: response.status(),
        });
        if (response.ok()) {
          const value = cartBadgeSchema.parse(await response.json());
          events.push({
            event: "get.authorized-body",
            at:
              response.request().timing().startTime +
              response.request().timing().responseEnd,
            page: id(page),
            quantity: value.totalQuantity,
          });
        }
      })().catch(() => {
        events.push({ event: "get.aborted-or-closed", at: Date.now() });
      });
      work.add(task);
      void task.finally(() => work.delete(task));
    });
  context.pages().forEach(listen);
  context.on("page", listen);
  return {
    events,
    mark,
    finish: async () => {
      await Promise.allSettled([...work]);
      const signals = events.filter((e) => e.event === "signal");
      expect(
        signals.every((e) =>
          ["invalidate", "identity-start", "identity-settled"].includes(
            String(e.signal),
          ),
        ),
      ).toBe(true);
      await info.attach("identity-timeline", {
        body: JSON.stringify({
          deadlineMs: 5000,
          retries: 0,
          sourceSha: process.env.HODASITE_BUILD_SHA,
          events,
        }),
        contentType: "application/json",
      });
    },
  };
}
async function fixtureSession(context: BrowserContext, customer: Customer) {
  const token = await encode({
    secret,
    salt: "hoda.customer.session",
    token: { sub: customer.id, sessionVersion: customer.sessionVersion },
    maxAge: 600,
  });
  await context.addCookies([
    {
      name: "hoda.customer.session",
      value: token,
      url: base,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
}
async function prepare(page: Page) {
  await page.goto(base + "/en/m/CA");
  await expect(page.locator(".moda-privacy-settings")).toBeEnabled();
  const reject = page.getByTestId("consent-reject");
  if (await reject.isVisible()) {
    await reject.click();
    await expect(reject).toBeHidden();
  }
  const studio = page.locator(".home-look-studio:visible").first();
  await expect(studio.locator(".editorial-piece")).toHaveCount(3);
  for (const piece of await studio.locator(".editorial-piece").all()) {
    const select = piece.locator(".home-look-size-select select");
    const value = await select
      .locator('option:not([disabled]):not([value=""])')
      .first()
      .getAttribute("value");
    if (!value) throw Error("Real available size required");
    await select.selectOption(value);
  }
  return studio;
}
async function customers() {
  const result: Customer[] = [];
  for (let i = 0; i < 2; i++)
    result.push(
      await db.customer.create({
        data: {
          email: `identity-${randomUUID()}@example.invalid`,
          isActive: true,
          isGuest: false,
        },
      }),
    );
  return result;
}
async function start(context: BrowserContext, page: Page) {
  const [a, b] = await customers();
  await fixtureSession(context, a);
  const studio = await prepare(page);
  await studio.locator(".editorial-total button").click();
  await expect(badge(page)).toHaveText("3");
  const actor = await context.newPage();
  await actor.goto(base + "/en/account?market=CA");
  await expect(
    actor.getByRole("button", { name: "Sign out", exact: true }),
  ).toBeEnabled();
  return { a, b, actor };
}
async function signout(actor: Page) {
  await actor.getByRole("button", { name: "Sign out", exact: true }).click();
}
async function signin(actor: Page, customer: Customer, beforeClick = () => {}) {
  // A real Auth.js verification against a valid isolated OTP challenge; no mail sent.
  const magic = randomBytes(32).toString("hex"),
    code = "427513";
  const challenge = await db.authOtp.create({
    data: {
      email: customer.email,
      codeHash: createHmac("sha256", secret)
        .update(customer.email + ":" + code)
        .digest("hex"),
      linkHash: createHash("sha256").update(magic).digest("hex"),
      expiresAt: new Date(Date.now() + 600000),
    },
  });
  await actor.goto(
    base +
      "/en/account/login#" +
      new URLSearchParams({ challenge: challenge.id, token: magic }),
  );
  await expect(actor.locator('input[name="token"]')).toHaveValue(magic);
  beforeClick();
  await actor
    .getByRole("button", { name: "Customer sign in", exact: true })
    .click();
  await expect
    .poll(
      async () =>
        !!(await db.authOtp.findUniqueOrThrow({ where: { id: challenge.id } }))
          .usedAt,
    )
    .toBe(true);
}
async function currentQuantity(
  context: BrowserContext,
  locale = "en",
  market = "CA",
) {
  const response = await context.request.get(
    base + `/api/cart/badge?locale=${locale}&market=${market}`,
  );
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toBe(
    "private, no-store, max-age=0",
  );
  return cartBadgeSchema.parse(await response.json());
}

for (const fallback of [false, true])
  test(`real logout/login: two accounts, zero and nonzero, ${fallback ? "local cookie fallback" : "Cookie Store"}`, async ({
    context,
    page,
    browser,
  }, info) => {
    if (fallback)
      await context.addInitScript(() =>
        Object.defineProperty(window, "cookieStore", {
          value: undefined,
          configurable: true,
        }),
      );
    const observation = await observe(context, info);
    try {
      const { a, b, actor } = await start(context, page);
      const seed = await browser.newContext();
      try {
        await fixtureSession(seed, b);
        const p = await seed.newPage(),
          studio = await prepare(p);
        await studio
          .locator(".editorial-piece")
          .first()
          .locator("button")
          .last()
          .click();
        await expect(badge(p)).toHaveText("1");
      } finally {
        await seed.close();
      }
      observation.mark("signout.submit");
      await signout(actor);
      await expect(badge(page)).toHaveText("0", { timeout: 5000 });
      expect(
        (await context.cookies()).find(
          (c) => c.name === "hoda.customer.session",
        ),
      ).toBeUndefined();
      observation.mark("signin.B.submit-next");
      await signin(actor, b, () => observation.mark("signin.submit"));
      await expect(badge(page)).toHaveText("1", { timeout: 5000 });
      expect(
        (await context.cookies()).find(
          (c) => c.name === "hoda.customer.session",
        )?.httpOnly,
      ).toBe(true);
      expect((await currentQuantity(context)).totalQuantity).toBe(1);
      await page.locator(".storefront-cart-toggle").click();
      await expect(
        page.locator(".moda-cart-drawer .moda-drawer-item"),
      ).toHaveCount(1);
      const saved = await db.cart.findFirstOrThrow({
        where: { customerId: a.id },
        include: { items: true },
      });
      expect(saved.items.reduce((n, i) => n + i.quantity, 0)).toBe(3);
      await page.reload();
      await expect(badge(page)).toHaveText("1");
    } finally {
      await observation.finish();
    }
  });

test("authorized new identity renders while an actual stale document is held", async ({
  context,
  page,
}, info) => {
  const observation = await observe(context, info);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let held = false;
  let navigation: Promise<unknown> | undefined;
  try {
    const { actor } = await start(context, page);
    // CDP may discard a completed resource body while its frame is navigating.
    // Capture the real authorized bytes before delivery, never substitute a count.
    await context.route("**/api/cart/badge?*", async (route) => {
      try {
        const response = await route.fetch(),
          body = await response.body();
        if (route.request().frame().page() === page && response.ok()) {
          const value = cartBadgeSchema.parse(JSON.parse(body.toString()));
          observation.events.push({
            event: "get.authorized-native-route",
            page: "tab-1",
            at: Date.now(),
            quantity: value.totalQuantity,
            status: response.status(),
          });
        }
        await route.fulfill({ response, body });
      } catch (error) {
        if (!route.request().failure()) throw error;
        observation.events.push({
          event: "get.explicitly-aborted-ticket",
          page: route.request().frame().page() === page ? "tab-1" : "tab-2",
          at: Date.now(),
        });
      }
    });
    await page.locator(".storefront-cart-toggle").click();
    await expect(
      page.locator(".moda-cart-drawer .moda-drawer-item"),
    ).toHaveCount(3);
    await page.route("**/*", async (route) => {
      if (!held && route.request().isNavigationRequest()) {
        const response = await route.fetch();
        await response.body();
        held = true;
        observation.mark("native.stale-document.held");
        await gate;
        await route.fulfill({ response });
      } else await route.fallback();
    });
    navigation = page.goto(base + "/en/m/CA").catch(() => {});
    await expect.poll(() => held).toBe(true);
    observation.mark("signout.submit");
    await signout(actor);
    // Locator reads wait for pending document navigation. Observe the still-live
    // old document directly through its existing MutationObserver binding.
    await expect
      .poll(
        () =>
          observation.events
            .filter((e) => e.event === "dom" && e.page === "tab-1")
            .at(-1)?.text,
        { timeout: 5000 },
      )
      .toBe("0");
    const last = observation.events
      .filter((e) => e.event === "dom" && e.page === "tab-1")
      .at(-1)!;
    expect(last.rows).toBe(0);
    expect(
      observation.events.some(
        (e) =>
          e.event === "get.authorized-native-route" &&
          e.quantity === 0 &&
          e.page === "tab-1",
      ),
    ).toBe(true);
    observation.mark("new-identity.DOM-before-stale-document-release");
    release();
    await navigation;
    await expect(badge(page)).toHaveText("0");
    await expect(
      page.locator(".moda-cart-drawer .moda-drawer-item"),
    ).toHaveCount(0);
  } finally {
    release();
    await navigation;
    await page.unrouteAll({ behavior: "wait" });
    await context.unrouteAll({ behavior: "wait" });
    await observation.finish();
  }
});

test("old committed action and its native Flight cannot restore the signed-out cart", async ({
  context,
  page,
}, info) => {
  const observation = await observe(context, info);
  let release!: () => void,
    held = false;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  try {
    const { a, actor } = await start(context, page);
    await page.goto(base + "/en/cart?market=CA");
    const form = page.locator("main .shop-cart-controls").first();
    await form.locator('input[name="quantity"]').fill("2");
    await page.route("**/*", async (route) => {
      const req = route.request();
      if (!held && req.method() === "POST" && req.headers()["next-action"]) {
        const response = await route.fetch();
        await response.body();
        held = true;
        observation.mark("A.native-action.committed-response.held");
        await gate;
        await route.fulfill({ response });
      } else await route.fallback();
    });
    await form.getByRole("button").click();
    await expect.poll(() => held).toBe(true);
    await signout(actor);
    await expect(badge(page)).toHaveText("0");
    release();
    await expect(form.locator("fieldset")).toBeEnabled();
    await expect(badge(page)).toHaveText("0");
    await page.locator(".storefront-cart-toggle").click();
    await expect(
      page.locator(".moda-cart-drawer .moda-drawer-item"),
    ).toHaveCount(0);
    expect(
      (
        await db.cart.findFirstOrThrow({
          where: { customerId: a.id },
          include: { items: true },
        })
      ).items.reduce((n, i) => n + i.quantity, 0),
    ).toBe(4);
  } finally {
    release();
    await page.unrouteAll({ behavior: "wait" });
    await observation.finish();
  }
});

test("503 after identity switch hides old rows and never fabricates zero", async ({
  context,
  page,
}, info) => {
  const observation = await observe(context, info);
  let unavailable = true;
  try {
    const { actor } = await start(context, page);
    await page.locator(".storefront-cart-toggle").click();
    await expect(
      page.locator(".moda-cart-drawer .moda-drawer-item"),
    ).toHaveCount(3);
    await page.route("**/api/cart/badge?*", (route) =>
      unavailable
        ? route.fulfill({ status: 503, json: { error: "UNAVAILABLE" } })
        : route.fallback(),
    );
    observation.mark("signout.submit");
    await signout(actor);
    await expect(page.locator(".storefront-cart-toggle")).toHaveAttribute(
      "aria-busy",
      "true",
    );
    await expect(badge(page)).toHaveText("…");
    await expect(
      page.locator(".moda-cart-drawer .moda-drawer-item"),
    ).toHaveCount(0);
    expect(
      observation.events
        .filter(
          (e) =>
            e.at >
              observation.events.find((x) => x.event === "signout.submit")!
                .at && e.event === "dom",
        )
        .some((e) => e.text === "0"),
    ).toBe(false);
    unavailable = false;
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(badge(page)).toHaveText("0");
  } finally {
    await page.unrouteAll({ behavior: "wait" });
    await observation.finish();
  }
});

test("offline and revoked session do not expose the previous drawer", async ({
  context,
  page,
}, info) => {
  const observation = await observe(context, info);
  try {
    const { a } = await start(context, page);
    await page.locator(".storefront-cart-toggle").click();
    await expect(
      page.locator(".moda-cart-drawer .moda-drawer-item"),
    ).toHaveCount(3);
    await context.setOffline(true);
    await expect(badge(page)).toHaveText("…");
    await expect(
      page.locator(".moda-cart-drawer .moda-drawer-item"),
    ).toHaveCount(0);
    await db.customer.update({
      where: { id: a.id },
      data: { sessionVersion: { increment: 1 } },
    });
    await context.setOffline(false);
    await expect(badge(page)).toHaveText("0");
    expect((await currentQuantity(context)).totalQuantity).toBe(0);
    await page.reload();
    await expect(badge(page)).toHaveText("0");
  } finally {
    await context.setOffline(false);
    await observation.finish();
  }
});

test("late old GET cannot restore the identity retired by a newer authorized GET", async ({
  context,
  page,
}, info) => {
  const observation = await observe(context, info);
  let release!: () => void,
    held = false;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  try {
    const { actor } = await start(context, page);
    await page.route("**/api/cart/badge?*", async (route) => {
      if (!held) {
        const response = await route.fetch();
        const body = await response.body();
        expect(
          cartBadgeSchema.parse(JSON.parse(body.toString())).totalQuantity,
        ).toBe(3);
        held = true;
        observation.mark("old-authorized-GET.held");
        await gate;
        try {
          await route.fulfill({ response, body });
        } catch {
          /* Invalidation explicitly aborts this obsolete ticket. */
        }
      } else await route.fallback();
    });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect.poll(() => held).toBe(true);
    await signout(actor);
    await expect(badge(page)).toHaveText("0");
    release();
    await page.unrouteAll({ behavior: "wait" });
    await expect(badge(page)).toHaveText("0");
  } finally {
    release();
    await page.unrouteAll({ behavior: "wait" });
    await observation.finish();
  }
});

test("real history and BFCache restoration revalidate the identity before showing rows", async ({
  context,
  page,
}, info) => {
  // No interception/CDP or unload listener: these would prevent real BFCache.
  const observation = await observe(context, info);
  try {
    const { actor } = await start(context, page);
    await page.goto(base + "/en/m/CA/looks");
    await signout(actor);
    await page.goBack();
    await expect(badge(page)).toHaveText("0");
    await info.attach("native-BFCache-policy", {
      body: JSON.stringify(
        await page.evaluate(() => {
          const navigation = performance.getEntriesByType(
            "navigation",
          )[0] as PerformanceNavigationTiming & {
            notRestoredReasons?: { toJSON: () => unknown };
          };
          return {
            type: navigation.type,
            notRestoredReasons: navigation.notRestoredReasons?.toJSON() ?? null,
          };
        }),
      ),
      contentType: "application/json",
    });
    await expect(
      page.locator(".moda-cart-drawer .moda-drawer-item"),
    ).toHaveCount(0);
    await page.goForward();
    await expect(badge(page)).toHaveText("0");
    await page.goBack();
    await expect(badge(page)).toHaveText("0");
    expect(
      observation.events.some((e) => e.event === "pageshow" && e.persisted),
    ).toBe(true);
    await page.reload();
    await expect(badge(page)).toHaveText("0");
  } finally {
    await observation.finish();
  }
});

test("simulated BFCache lifecycle boundary stays pending until a new authorized GET", async ({
  context,
  page,
}, info) => {
  // Handler coverage only. The strict native BFCache test above remains intact
  // and reports browser ineligibility instead of claiming a synthetic restore.
  const observation = await observe(context, info);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  try {
    const { actor } = await start(context, page);
    await page.locator(".storefront-cart-toggle").click();
    await expect(
      page.locator(".moda-cart-drawer .moda-drawer-item"),
    ).toHaveCount(3);
    await page.route("**/api/cart/badge?*", async (route) => {
      await gate;
      try {
        const response = await route.fetch();
        await route.fulfill({ response });
      } catch {
        /* pagehide/pageshow explicitly abort obsolete tickets. */
      }
    });
    await page.evaluate(() =>
      window.dispatchEvent(
        new PageTransitionEvent("pagehide", { persisted: true }),
      ),
    );
    await signout(actor);
    await page.evaluate(() =>
      window.dispatchEvent(
        new PageTransitionEvent("pageshow", { persisted: true }),
      ),
    );
    await expect(badge(page)).toHaveText("…");
    await expect(
      page.locator(".moda-cart-drawer .moda-drawer-item"),
    ).toHaveCount(0);
    release();
    await expect(badge(page)).toHaveText("0", { timeout: 5000 });
  } finally {
    release();
    await page.unrouteAll({ behavior: "wait" });
    await observation.finish();
  }
});

test("market and locale navigation keep authorized contexts separate", async ({
  context,
  page,
}, info) => {
  const observation = await observe(context, info);
  try {
    await start(context, page);
    const initial = await currentQuantity(context);
    await page.goto(base + "/tr/m/TR");
    await expect(badge(page)).toHaveText("3");
    const tr = await currentQuantity(context, "tr", "TR");
    expect(tr.context).not.toBe(initial.context);
    await page.goto(base + "/fa/m/IR");
    await expect(badge(page)).toHaveText("3");
    const fa = await currentQuantity(context, "fa", "IR");
    expect(fa.context).not.toBe(tr.context);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    // IR explicitly supports fa only. Do not mutate approved market settings
    // merely to make a cross-language fixture valid.
    const unsupported = await context.request.get(
      base + "/api/cart/badge?locale=en&market=IR",
    );
    expect(unsupported.status()).toBe(400);
    await page.goto(base + "/fa/m/CA");
    await expect(badge(page)).toHaveText("3");
    expect((await currentQuantity(context, "fa", "CA")).context).toBe(
      initial.context,
    );
    await page.locator('.storefront-languages a[aria-label="English"]').click();
    await expect(badge(page)).toHaveText("3");
    await expect(page).toHaveURL(/\/en\/m\/CA$/);
    expect((await currentQuantity(context, "en", "CA")).context).toBe(
      initial.context,
    );
    const other = await context.newPage();
    await other.goto(base + "/tr/m/TR");
    await expect(badge(other)).toHaveText("3");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await other.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(badge(page)).toHaveText("3");
    await expect(badge(other)).toHaveText("3");
  } finally {
    await observation.finish();
  }
});

test("an authorized SSR document keeps drawer rows unavailable before hydration", async ({
  context,
  page,
  browser,
}) => {
  await start(context, page);
  const plain = await browser.newContext({ javaScriptEnabled: false });
  try {
    await plain.addCookies(await context.cookies());
    const document = await plain.newPage();
    await document.goto(base + "/en/m/CA");
    await expect(document.locator(".storefront-cart-toggle")).toBeDisabled();
    await expect(badge(document)).toHaveText("…");
    await expect(
      document.locator(".moda-cart-drawer .moda-drawer-item"),
    ).toHaveCount(0);
    await expect(document.locator(".moda-cart-drawer")).toHaveAttribute(
      "aria-busy",
      "true",
    );
  } finally {
    await plain.close();
  }
});

test("server-observed session revocation never projects the former owner's cart", async ({
  context,
  page,
}, info) => {
  const observation = await observe(context, info);
  try {
    const { a } = await start(context, page);
    await page.bringToFront();
    await page.goto(base + "/en/cart?market=CA");
    const form = page.locator("main .shop-cart-controls").first();
    await form.locator('input[name="quantity"]').fill("2");
    // Stage the input/focus and finish the initial authorized read BEFORE the
    // fixture revokes the session. This case targets action-observed revocation,
    // not the separately tested focus/bootstrap-GET revocation interleaving.
    await expect(badge(page)).toHaveText("3");
    const owned = await db.cart.findFirstOrThrow({
      where: { customerId: a.id },
    });
    await db.customer.update({
      where: { id: a.id },
      data: { sessionVersion: { increment: 1 } },
    });
    observation.mark("revoked-session.action.submit");
    await form.getByRole("button").click();
    await expect(badge(page)).toHaveText("2", { timeout: 5000 });
    const authorized = await currentQuantity(context);
    expect(authorized.totalQuantity).toBe(2);
    const previous = await db.cart.findUniqueOrThrow({
      where: { id: owned.id },
      include: { items: true },
    });
    expect(previous.items.reduce((sum, item) => sum + item.quantity, 0)).toBe(
      3,
    );
    await page.locator(".storefront-cart-toggle").click();
    await expect(
      page.locator(".moda-cart-drawer .moda-drawer-item"),
    ).toHaveCount(1);
    expect(
      observation.events.some(
        (e) =>
          e.event === "get.authorized-body" &&
          e.page === "tab-1" &&
          e.quantity === 2,
      ),
    ).toBe(true);
  } finally {
    await observation.finish();
  }
});

test("a delayed first document cannot overwrite a newer committed cart scope or flash zero", async ({
  context,
  page,
}, info) => {
  const observation = await observe(context, info);
  let release!: () => void,
    held = false;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let navigation: Promise<unknown> | undefined;
  try {
    await page.route("**/*", async (route) => {
      if (!held && route.request().isNavigationRequest()) {
        const response = await route.fetch();
        await response.body();
        held = true;
        observation.mark("old-empty-first-document.held");
        await gate;
        await route.fulfill({ response });
      } else await route.fallback();
    });
    navigation = page.goto(base + "/en/m/CA");
    await expect.poll(() => held).toBe(true);
    const other = await context.newPage(),
      studio = await prepare(other);
    await studio.locator(".editorial-total button").click();
    await expect(badge(other)).toHaveText("3");
    expect((await currentQuantity(context)).totalQuantity).toBe(3);
    observation.mark("other-tab.real-commit.quantity3");
    release();
    await navigation;
    await expect(badge(page)).toHaveText("3", { timeout: 5000 });
    const committedAt = observation.events.find(
      (e) => e.event === "other-tab.real-commit.quantity3",
    )!.at;
    expect(
      observation.events
        .filter(
          (e) => e.event === "dom" && e.page === "tab-1" && e.at >= committedAt,
        )
        .some((e) => e.text === "0"),
    ).toBe(false);
  } finally {
    release();
    await navigation;
    await page.unrouteAll({ behavior: "wait" });
    await observation.finish();
  }
});

test("baseline fixture replay accepts the new authorized context without reload", async ({
  context,
  page,
}, info) => {
  const observation = await observe(context, info);
  try {
    const { b } = await start(context, page);
    let documents = 0;
    page.on("request", (request) => {
      if (request.isNavigationRequest()) documents++;
    });
    await fixtureSession(context, b); // Controlled baseline interleaving, not a native sign-in claim.
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(badge(page)).toHaveText("0", { timeout: 5000 });
    expect(documents).toBe(0);
    expect((await currentQuantity(context)).totalQuantity).toBe(0);
  } finally {
    await observation.finish();
  }
});
