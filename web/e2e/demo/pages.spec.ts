import { test, expect } from "@playwright/test";
import { SCREENS, errorsOf, faintWords, tooWide } from "../look";

/**
 * Every page of the public demo, as a visitor sees it, by day and by night on both screens.
 *
 * The demo has no database and no password, and its pages are stored when it is built, so no other
 * spec opens them. The pictures are kept by CI as `demo-pictures`. The README takes its own from
 * there, because everything in them is invented.
 */
const PAGES = [
  { name: "start", path: "/dashboard" },
  { name: "plan", path: "/plan" },
  { name: "plan-questions", path: "/plan/new" },
  { name: "workouts", path: "/workouts" },
  { name: "routines", path: "/routines" },
  { name: "exercises", path: "/mappings" },
  { name: "settings", path: "/settings" },
  { name: "connect", path: "/setup" },
];

for (const { size, width, height } of SCREENS) {
  for (const light of ["day", "night"] as const) {
    test(`the demo on a ${size} screen by ${light}`, async ({ page }) => {
      const errors = errorsOf(page);
      await page.emulateMedia({ colorScheme: light === "day" ? "light" : "dark", reducedMotion: "reduce" });
      await page.setViewportSize({ width, height });
      await page.route("**/api/**", (route) => route.abort());

      const look = async (name: string) => {
        await expect.soft(page.locator("h1").first(), `${name} has a title`).toBeVisible();
        expect.soft(await tooWide(page), `${name} fits`).toEqual([]);
        expect.soft(await faintWords(page), `every word of ${name} can be read`).toEqual([]);
        await page.screenshot({ path: `test-results/demo/pictures/${name}-${size}-${light}.png` });
      };
      for (const { name, path } of PAGES) {
        await test.step(name, async () => {
          expect.soft((await page.goto(path))?.status(), `${name} status`).toBe(200);
          await look(name);
        });
      }
      await test.step("the way to Garmin, on the start page", async () => {
        await page.goto("/dashboard");
        const way = page.locator(".way");
        await way.scrollIntoViewIfNeeded();
        await way.screenshot({ path: `test-results/demo/pictures/way-${size}-${light}.png` });
        // Without movement nothing moves, and with it the picture does.
        const moving = () => page.evaluate(() => document.getAnimations().length);
        expect.soft(await moving(), "a visitor who asks for less motion").toBe(0);
        await page.emulateMedia({ reducedMotion: "no-preference" });
        await expect.poll(moving, "a visitor who does not").toBeGreaterThan(20);
        await page.emulateMedia({ reducedMotion: "reduce" });
      });
      await test.step("one workout, from the list", async () => {
        await page.goto("/workouts");
        // The list is drawn twice, for a wide screen and for a phone, and the page shows one.
        await page.locator('main a[href^="/workouts/"]:visible').first().click();
        await expect(page).toHaveURL(/\/workouts\/.+/);
        await look("workout");
      });
      await test.step("another exercise for one of the plan", async () => {
        await page.route("**/api/plan/replacements?*", (route) => route.continue());
        await page.goto("/plan");
        await page.getByRole("button", { name: /^Replace / }).first().click();
        const rows = page.locator("dialog[open] .rows button");
        await expect(rows.first()).toBeVisible();
        expect.soft(await tooWide(page), "the exercises fit").toEqual([]);
        await page.screenshot({ path: `test-results/demo/pictures/plan-replace-${size}-${light}.png` });
        await rows.first().click();
        await expect.soft(rows, "it asks for the reason").toHaveCount(3);
      });
      expect.soft(errors, "errors on the pages").toEqual([]);
    });
  }
}
