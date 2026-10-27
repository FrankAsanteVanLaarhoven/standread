import { defineConfig, devices } from "@playwright/test";

const API_PORT = Number(process.env.NQFIN_E2E_API_PORT ?? 8123);
const WEB_PORT = Number(process.env.NQFIN_E2E_WEB_PORT ?? 3123);

/**
 * Browser journeys against the production build and a real durable API.
 *
 * `next start`, never `next dev`: the thing shipped is the thing tested, and a
 * page can behave differently once it is built. The API is a separate real
 * process so a test can kill it and prove what survives.
 *
 * One worker. These tests share one backend and one store, and a second worker
 * would let one test's account and connections appear inside another's
 * assertions.
 */
export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  globalTeardown: "./e2e/global-teardown.ts",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? "line" : "list",
  timeout: 60_000,
  expect: { timeout: 10_000 },

  use: {
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },

  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],

  webServer: {
    command: `npx next start --hostname 127.0.0.1 --port ${WEB_PORT}`,
    url: `http://127.0.0.1:${WEB_PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      NQFIN_API_BASE_URL: `http://127.0.0.1:${API_PORT}`,
      NQFIN_SECURE_COOKIES: "false",
    },
  },
});
