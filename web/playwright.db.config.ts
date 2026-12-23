import { defineConfig, devices } from "@playwright/test";
import { DB_PASSWORD, DB_URL } from "./e2e/db/shared";

/**
 * The specs that need rows in a database (e2e/db).
 *
 * The smoke suite in playwright.config.ts starts the app with no database on
 * purpose, so it cannot see what a page does with real rows. These specs start
 * their own production server against TEST_DATABASE_URL and look at the pages
 * in a real browser.
 *
 * Nothing runs without TEST_DATABASE_URL. The specs add rows and change the
 * saved profile for the length of the run, so the database has to be one that
 * is named for it. A value set here also wins over .env.local, so the server
 * cannot read a developer's own database from that file.
 *
 * The three zones differ on purpose. The server runs in UTC, the browser in
 * America/Anchorage, and the specs save a third zone in the profile. A time on
 * a page then says which of the three produced it.
 *
 * A port of its own, for the reason playwright.config.ts gives, and never a
 * server that is already running: it could hold another database.
 */
if (!DB_URL) {
  throw new Error(
    "TEST_DATABASE_URL is not set. These specs write rows, so name a database they may write to.",
  );
}

const PORT = process.env.E2E_DB_PORT ?? "8098";

export default defineConfig({
  testDir: "./e2e/db",
  outputDir: "./test-results/db",
  timeout: 90_000,
  // The specs change one saved profile, so they run one after the other.
  workers: 1,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
    timezoneId: "America/Anchorage",
    locale: "en-US",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx next start --port ${PORT} --hostname 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}/login`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      H2G_PASSWORD: DB_PASSWORD,
      NODE_ENV: "production",
      DATABASE_URL: DB_URL,
      TZ: "UTC",
      LANG: "en_US.UTF-8",
      LC_ALL: "en_US.UTF-8",
    },
  },
});
