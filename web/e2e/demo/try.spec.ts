import { test, expect, type Page } from "@playwright/test";
import { SCREENS, errorsOf, tooWide } from "../look";

/**
 * The whole way of a visitor who tries hevy2garmin with their own accounts (#910), from the first
 * button to the workout on Garmin. The page is the real one. The answers of Hevy and Garmin are
 * invented here, because CI has no account with either. Its pictures are in `demo-pictures`.
 */
const at = (days: number, minutes = 0) => new Date(Date.UTC(2026, 7, 20, 17, minutes) - days * 86_400_000).toISOString();
const WORKOUTS = [
  { id: "w1", title: "Push day A", start: at(1), end: at(1, 56), exercises: 4, sets: 15 },
  { id: "w2", title: "Pull day A", start: at(3), end: at(3, 61), exercises: 5, sets: 18 },
  { id: "w3", title: "Legs with a long name that a phone cannot show in one line", start: at(5), end: null, exercises: 1, sets: 1 },
];

/** Answers for the server, and remembers what the page asked. */
async function server(page: Page) {
  const state = { hevy: false, garmin: false, send: { status: 200, body: { status: "sent", url: "https://connect.garmin.com/modern/activity/1" } as object }, asked: [] as Array<{ path: string; body: unknown }> };
  await page.route("**/api/try/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    state.asked.push({ path, body: route.request().postDataJSON() });
    const json = (body: object, status = 200) => route.fulfill({ status, json: body });
    if (path === "/api/try/me") return json(state.hevy ? { hevy: { username: "sam_lifts" }, garmin: state.garmin, workouts: WORKOUTS } : { hevy: null, garmin: false, workouts: [] });
    if (path === "/api/try/garmin") return json({ status: "needs_mfa", session_id: "s1", mfa_method: "email" });
    if (path === "/api/try/garmin/code") {
      state.garmin = true;
      return json({ status: "connected" });
    }
    if (path === "/api/try/send") return json(state.send.body, state.send.status);
    if (path === "/api/try/forget") {
      state.hevy = state.garmin = false;
      return json({ ok: true });
    }
    return route.abort();
  });
  return state;
}

for (const { size, width, height } of SCREENS) {
  for (const light of ["day", "night"] as const) {
    test(`a visitor sends one workout on a ${size} screen by ${light}`, async ({ page }) => {
      const errors = errorsOf(page);
      await page.emulateMedia({ colorScheme: light === "day" ? "light" : "dark", reducedMotion: "reduce" });
      await page.setViewportSize({ width, height });
      const state = await server(page);
      const title = (words: string) => expect(page.getByRole("heading", { level: 1 })).toHaveText(words);
      const look = async (step: string) => {
        expect.soft(await tooWide(page), `${step} fits`).toEqual([]);
        await page.screenshot({ path: `test-results/demo/pictures/try-${step}-${size}-${light}.png`, fullPage: true });
      };

      await page.goto("/try");
      await title("Try it with your own workout");
      await expect(page.getByRole("link", { name: "Sign in with Hevy" })).toHaveAttribute("href", "/api/try/hevy");
      await look("1-first");
      await page.getByRole("link", { name: "What this site reads and keeps" }).click();
      await title("What this site reads and keeps");
      await look("5-privacy");

      state.hevy = true;
      await page.goto("/try");
      await title("Now sign in to Garmin");
      await page.getByRole("button", { name: "Sign in to Garmin" }).click();
      await page.getByLabel("Garmin email").fill("sam@example.org");
      await page.getByLabel("Garmin password").fill("not-a-password");
      await look("2-garmin");
      await page.getByRole("button", { name: "Connect Garmin" }).click();
      await page.getByPlaceholder("Verification code").fill("123456");
      await page.getByRole("button", { name: "Send the code" }).click();

      await title("Choose the workout to send");
      await page.getByRole("radio", { name: /Pull day A/ }).check();
      await look("3-choose");
      expect(state.asked.map((a) => a.path), "nothing is sent before the press").not.toContain("/api/try/send");
      await page.getByRole("button", { name: "Send it to Garmin" }).click();

      await title("It is on Garmin");
      await expect(page.getByRole("link", { name: "Open it on Garmin" })).toHaveAttribute("href", "https://connect.garmin.com/modern/activity/1");
      await look("4-sent");
      expect(state.asked.filter((a) => a.path === "/api/try/send").map((a) => a.body)).toEqual([{ id: "w2" }]);

      await page.getByRole("button", { name: "End both now" }).click();
      await title("Try it with your own workout");
      expect.soft(errors, "errors on the page").toEqual([]);
    });
  }
}

test("a send that did not work says so, and claims nothing about Garmin", async ({ page }) => {
  const state = await server(page);
  state.hevy = state.garmin = true;
  state.send = { status: 401, body: { error: "Sign in to Garmin again.", code: "garmin" } };
  await page.goto("/try");
  await page.getByRole("button", { name: "Send it to Garmin" }).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText("Sign in to Garmin again.");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Now sign in to Garmin");
});

test("somebody who said no in Hevy reads that nothing was read", async ({ page }) => {
  await server(page);
  await page.goto("/try?hevy=refused");
  await expect(page.locator("main").getByRole("alert")).toHaveText("You did not allow it in Hevy, so nothing was read.");
  await expect(page).toHaveURL(/\/try$/);
});

test("the real first step leads to Hevy, with this site as the way back", async ({ request, baseURL }) => {
  const res = await request.get("/api/try/hevy", { maxRedirects: 0 });
  expect(res.status()).toBe(303);
  const to = new URL(res.headers().location);
  expect(`${to.origin}${to.pathname}`).toBe("https://hevy.com/oauth/authorize");
  expect(to.searchParams.get("client_id")).toBe("ci-app");
  // The server names itself localhost here, whatever address the browser used.
  const back = new URL(to.searchParams.get("redirect_uri")!);
  expect(`${back.port}${back.pathname}`).toBe(`${new URL(baseURL!).port}/api/try/hevy/back`);
  const me = await request.get("/api/try/me");
  expect(await me.json()).toEqual({ hevy: null, garmin: false, workouts: [] });
});
