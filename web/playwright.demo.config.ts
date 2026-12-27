import { defineConfig, devices } from "@playwright/test";

/**
 * The public demo (e2e/demo). It needs a build made with DEMO_MODE=true, because the demo's pages are
 * stored when it is built. The server gets no database and no password, like the real demo.
 *
 * A port of its own and never a server that is already running, for the reasons playwright.config.ts gives.
 */
const PORT = process.env.E2E_DEMO_PORT ?? "8099";

export default defineConfig({
  testDir: "./e2e/demo",
  outputDir: "./test-results/demo",
  timeout: 90_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: { ...devices["Desktop Chrome"], baseURL: `http://127.0.0.1:${PORT}`, trace: "retain-on-failure" },
  webServer: {
    command: `npx next start --port ${PORT} --hostname 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}/dashboard`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: { DEMO_MODE: "true", NODE_ENV: "production", DATABASE_URL: "", H2G_PASSWORD: "" },
  },
});
