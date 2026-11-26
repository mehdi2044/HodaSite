import { defineConfig } from "@playwright/test";
if (
  !process.env.CART_IDENTITY_APP_URL ||
  !process.env.CART_IDENTITY_DATABASE_URL
)
  throw Error("Explicit isolated identity preview and database required");
const database = new URL(process.env.CART_IDENTITY_DATABASE_URL);
if (!database.pathname.endsWith("_test"))
  throw Error("Only isolated test databases permitted");
export default defineConfig({
  testDir: "tests/acceptance",
  testMatch: "cart-identity.spec.ts",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 120000,
  expect: { timeout: 5000 },
  outputDir:
    process.env.CART_IDENTITY_ARTIFACTS ?? "test-results/cart-identity",
  reporter: [
    ["list"],
    [
      "json",
      {
        outputFile:
          process.env.CART_IDENTITY_REPORT ?? "test-results/cart-identity.json",
      },
    ],
  ],
  use: {
    baseURL: process.env.CART_IDENTITY_APP_URL,
    serviceWorkers: "block",
    trace: "on",
    screenshot: "only-on-failure",
    launchOptions: { ignoreDefaultArgs: ["--disable-back-forward-cache"] },
  },
});
