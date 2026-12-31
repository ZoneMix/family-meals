import { defineConfig } from "@playwright/test";

/** Runs against the production build, so run `npm run build` first. */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  workers: 4,
  timeout: 40_000,
  expect: { timeout: 10_000 },
  reporter: "list",
  use: { channel: "chrome", locale: "en-US", viewport: { width: 390, height: 844 }, hasTouch: true, trace: "retain-on-failure" },
});
