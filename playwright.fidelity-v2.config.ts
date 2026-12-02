import { defineConfig, devices } from "@playwright/test";

// Same browser and deadlines as the original e2e suite, but an explicit seed
// profile and a fresh server/database supplied by the required fidelity job.
export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "fidelity-contracts-v2.spec.ts",
  workers: 1,
  outputDir: "test-results/fidelity-v2-browser",
  use: {
    ...devices["Pixel 7"],
    baseURL: process.env.MODA4_APP_URL ?? "http://127.0.0.1:3000",
    trace: "retain-on-failure",
  },
});
