import { defineConfig } from "@playwright/test";
if (!process.env.H6_BADGE_APP_URL)
  throw Error("Explicit isolated H6_BADGE_APP_URL required");
export default defineConfig({
  testDir: "tests",
  testMatch: ["acceptance/h6-cart-badge.spec.ts"],
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 120000,
  expect: { timeout: 5000 },
  outputDir: process.env.H6_BADGE_ARTIFACTS ?? "test-results/h6-badge",
  reporter: [
    ["list"],
    [
      "json",
      {
        outputFile:
          process.env.H6_BADGE_REPORT ?? "test-results/h6-badge-report.json",
      },
    ],
  ],
  use: {
    baseURL: process.env.H6_BADGE_APP_URL,
    trace: "on",
    screenshot: "only-on-failure",
    serviceWorkers: "block",
  },
});
