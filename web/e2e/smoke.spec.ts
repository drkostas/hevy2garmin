import { test, expect, type Page } from "@playwright/test";

/**
 * Type the password and submit.
 *
 * The login form is a "use client" component inside <Suspense>, so the
 * server-rendered button ships with `disabled` (password state is ""). A bare
 * fill() writes the DOM value, but until React hydrates there is no onChange
 * listener to lift it into state, so the button stays disabled and the click
 * times out. Re-fill under toPass until hydration has attached the handler and
 * the button actually enables.
 */
async function signIn(page: Page, password: string): Promise<void> {
  const field = page.getByTestId("login-password");
  const submit = page.getByTestId("login-submit");
  await expect(async () => {
    await field.fill(password);
    await expect(submit).toBeEnabled({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await submit.click();
}

test.describe("dashboard smoke (no database, password auth)", () => {
  test("gated pages redirect to login, login works, pages render, /sync redirects", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
    await signIn(page, "test-pw");
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.locator("h1").first()).toBeVisible();
    for (const path of ["/setup", "/routines", "/workouts", "/settings", "/mappings"]) {
      const res = await page.goto(path);
      expect(res?.status(), `${path} status`).toBeLessThan(500);
      await expect(page.locator("h1").first()).toBeVisible();
    }
    await page.goto("/sync");
    await expect(page).toHaveURL(/\/dashboard/);
    await page.goto("/history");
    await expect(page).toHaveURL(/\/workouts$/);
  });
  test("every nav destination is reachable by clicking the nav", async ({ page }) => {
    // goto() proves a route renders; it says nothing about whether a user can
    // get there. Walk the nav itself so a broken Link, a wrong href or a nav
    // that fails to render is caught. A wide screen shows the pages in a bar, and
    // a phone shows them after the menu is opened.
    await page.goto("/login");
    await signIn(page, "test-pw");
    await expect(page).toHaveURL(/\/dashboard/);

    const destinations: [label: string, path: string][] = [
      ["Workouts", "/workouts"],
      ["Routines", "/routines"],
      ["Exercises", "/mappings"],
      ["Settings", "/settings"],
      ["Start", "/dashboard"],
    ];
    const opener = page.getByRole("button", { name: "Open the menu" });

    for (const [label, path] of destinations) {
      const phone = await opener.isVisible();
      if (phone) await opener.click();
      await page.locator("nav:visible").getByRole("link", { name: label, exact: true }).click();
      await expect(page, `nav "${label}" should land on ${path}`).toHaveURL(new RegExp(`${path}$`));
      // The menu covers the page of a phone, so it has to be gone after a choice.
      await expect(page.getByRole("dialog", { name: "Menu" })).toBeHidden();
      await expect(page.locator("h1").first()).toBeVisible();
    }

    // The first visit is not in the menu. The settings lead to it.
    await page.goto("/settings");
    await page.getByRole("link", { name: "Change them" }).click();
    await expect(page).toHaveURL(/\/setup$/);
    await expect(page.locator("h1").first()).toBeVisible();
  });

  test("a wrong password stays on login with an error", async ({ page }) => {
    await page.goto("/login");
    await signIn(page, "nope");
    await expect(page.getByText("Incorrect password")).toBeVisible();   // (role=alert is shared with Next's route announcer)
    await expect(page).toHaveURL(/\/login/);
  });
});
