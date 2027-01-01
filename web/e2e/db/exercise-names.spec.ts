import { mkdirSync } from "node:fs";
import { test, expect } from "@playwright/test";
import postgres from "postgres";
import { SCHEMA_STATEMENTS } from "../../lib/schema";
import { SCREENS, errorsOf, tooWide } from "../look";
import { DB_PASSWORD, DB_URL, PICTURES } from "./shared";

/**
 * The search for a name on Garmin, in a real browser: by keyboard on a wide screen and by a press on
 * a phone, with a picture of the open list on each (#944). The saved pairs are invented.
 */
const OURS = "e2e Bug Crawl";
const KNOWN = "e2e Dead Bug";
const UNKNOWN = "e2e Odd Pair";

let sql: ReturnType<typeof postgres>;
const clean = () => sql`DELETE FROM custom_mappings WHERE hevy_name = ANY(${[OURS, KNOWN, UNKNOWN]})`;
const saved = async (name: string) => (await sql`SELECT category, subcategory FROM custom_mappings WHERE hevy_name = ${name}`).map((r) => [Number(r.category), Number(r.subcategory)]);

test.beforeAll(async () => {
  mkdirSync(PICTURES, { recursive: true });
  sql = postgres(DB_URL, { max: 1, prepare: false, onnotice: () => {} });
  for (const statement of SCHEMA_STATEMENTS) await sql.unsafe(statement);
  await clean();
  await sql`INSERT INTO custom_mappings (hevy_name, category, subcategory) VALUES (${KNOWN}, 11, 1), (${UNKNOWN}, 11, 900)`;
});

test.afterAll(async () => {
  if (!sql) return;
  await clean();
  await sql.end();
});

for (const { size, width, height } of SCREENS) {
  test(`search a name on Garmin on a ${size} screen`, async ({ page }) => {
    const errors = errorsOf(page);
    await sql`DELETE FROM custom_mappings WHERE hevy_name = ${OURS}`;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width, height });
    await page.route("**/api/unmapped-exercises", (route) => route.fulfill({ json: { unmapped: [] } }));
    expect((await page.request.post("/api/login", { data: { password: DB_PASSWORD } })).status(), "sign in").toBe(200);
    await page.goto("/mappings");
    await expect(page.getByText("Dead Bug, Hip Stability").first()).toBeVisible();
    await expect(page.getByText("Hip Stability, number 900").first()).toBeVisible();

    const form = page.locator("#mapping-form");
    const field = form.getByRole("combobox", { name: "Exercise on Garmin" });
    await page.getByPlaceholder("Cable Lateral Raise").fill(OURS);
    await field.fill("zebra crossing");
    await expect(form.getByRole("status")).toHaveText("No exercise has these words in its name.");
    await field.press("Escape");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form.getByRole("alert")).toContainText("Choose an exercise in the list");

    await field.fill("bug dead");
    const first = form.getByRole("option").first();
    await expect(first).toHaveText("Dead Bug, Hip Stability");
    await field.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: `${PICTURES}/exercise-search-open-${size}.png` });
    expect(await tooWide(page), "the open list fits").toEqual([]);

    if (size === "phone") await first.click();
    else {
      await expect(field).toHaveAttribute("aria-activedescendant", (await first.getAttribute("id"))!);
      await field.press("ArrowDown");
      await field.press("ArrowUp");
      await field.press("Enter");
    }
    await expect(field).toHaveValue("Dead Bug, Hip Stability");
    await expect(field).toHaveAttribute("aria-expanded", "false");
    await expect(form.getByRole("alert"), "a choice answers the message").toHaveCount(0);
    await form.getByText("Group and number: Hip Stability, 1").click();
    await expect(form.getByLabel("Group on Garmin")).toHaveValue("11");
    await expect(form.getByLabel("Number in it")).toHaveValue("1");
    await page.screenshot({ path: `${PICTURES}/exercise-search-chosen-${size}.png` });

    await form.getByRole("button", { name: "Save" }).click();
    await expect(form.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
    expect(await saved(OURS)).toEqual([[11, 1]]);

    // A saved pair that the list does not have opens with its numbers and stays as it is.
    await page.getByRole("searchbox", { name: "Search an exercise" }).fill(UNKNOWN);
    await page.getByRole("button", { name: `Change the name of ${UNKNOWN}` }).click();
    await expect(form.getByText("Group and number: Hip Stability, 900")).toBeVisible();
    await expect(field).toHaveValue("");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
    expect(await saved(UNKNOWN)).toEqual([[11, 900]]);
    expect(errors, "errors on the page").toEqual([]);
  });
}
