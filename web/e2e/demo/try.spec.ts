import { test, expect, type Page } from "@playwright/test";
import { answersFrom, exercisesOf, planFrom, swapped, swapsFor, tryView } from "../../lib/try-plan";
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
      await title("Try it with your own workouts");
      await expect(page.getByRole("link", { name: "Sign in with Hevy" })).toHaveAttribute("href", "/api/try/hevy");
      await look("1-first");
      await page.getByRole("link", { name: "What this site reads and keeps" }).click();
      await title("What this site reads and keeps");
      await look("5-privacy");

      state.hevy = true;
      await page.goto("/try");
      await title("Your workouts are here");
      await look("1b-hevy");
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
      await title("Try it with your own workouts");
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
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your workouts are here");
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

/** An invented half year: three workouts in turn, one on every second day, and more weight every four weeks. */
const DAY = 86_400_000;
const ex = (title: string, kg: number, reps: number) => ({ title, sets: Array.from({ length: 3 }, () => ({ type: "normal", weight_kg: kg, reps })) });
const halfYear = Array.from({ length: 84 }, (_, i) => {
  const start = Date.now() - (84 - i) * 2 * DAY, more = Math.floor(i / 14) * 2.5;
  const exercises = [
    [ex("Bench Press (Barbell)", 60 + more, 8), ex("Incline Bench Press (Dumbbell)", 24, 10), ex("Lateral Raise (Dumbbell)", 10, 14), ex("Triceps Pushdown", 25 + more, 15)],
    [ex("Squat (Barbell)", 80 + more, 8), ex("Leg Press (Machine)", 120 + more, 12), ex("Seated Leg Curl (Machine)", 40, 13), ex("Seated Calf Raise", 40, 15)],
    [ex("Lat Pulldown (Cable)", 50 + more, 12), ex("Seated Cable Row - Bar Grip", 50, 11), ex("Bicep Curl (Dumbbell)", 12, 10), ex("Face Pull", 20, 15)],
  ][i % 3]!;
  return { start_time: new Date(start).toISOString(), end_time: new Date(start + 58 * 60_000).toISOString(), exercises };
});

/** The planner looks for the best week for some seconds on a busy machine. */
const PLANNED = { timeout: 45_000 };

/** The real planner behind the two addresses. Only the sign-in and the seal are left out. */
async function planner(page: Page, log = halfYear) {
  let plan: Exclude<Awaited<ReturnType<typeof planFrom>>, string>;
  await page.route("**/api/try/plan", async (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { workouts: log.length, exercises: exercisesOf(log), start: answersFrom(log), log: "sealed" } });
    const { answers } = route.request().postDataJSON();
    const made = await planFrom({ workouts: answers.workouts, minutes: answers.minutes, more: [], never: answers.never, steps: {} }, log);
    if (typeof made === "string") return route.fulfill({ status: 409, json: { error: made } });
    plan = made;
    return route.fulfill({ json: { plan: "sealed", view: tryView(plan, log) } });
  });
  await page.route("**/api/try/plan/replace", async (route) => {
    const b = route.request().postDataJSON();
    if (!b.to) return route.fulfill({ json: { ok: true, replacements: swapsFor(plan, log, b.workout, b.from) } });
    plan = swapped(plan, log, b.workout, b.from, b.to, b.reason)!;
    return route.fulfill({ json: { ok: true, plan: "sealed", view: tryView(plan, log) } });
  });
}

for (const { size, width, height } of SCREENS) {
  for (const light of ["day", "night"] as const) {
    test(`a visitor gets a gym plan from their own workouts on a ${size} screen by ${light}`, async ({ page }) => {
      const errors = errorsOf(page);
      await page.emulateMedia({ colorScheme: light === "day" ? "light" : "dark", reducedMotion: "reduce" });
      await page.setViewportSize({ width, height });
      const state = await server(page);
      await planner(page);
      state.hevy = true;
      const h1 = page.getByRole("heading", { level: 1 });
      const look = async (step: string) => {
        expect.soft(await tooWide(page), `${step} fits`).toEqual([]);
        await page.screenshot({ path: `test-results/demo/pictures/tryplan-${step}-${size}-${light}.png`, fullPage: true });
      };

      await page.goto("/try");
      await page.getByRole("link", { name: "Make my gym plan" }).click();
      await expect(h1).toHaveText("Plan your gym workouts");
      await expect(page.getByText("fit your 84 workouts")).toBeVisible();
      await look("1-questions");
      await page.getByRole("button", { name: "Show me the plan" }).first().click();

      await expect(page.getByText("Your next workout, about")).toBeVisible(PLANNED);
      const first = await h1.textContent();
      await look("2-plan");
      const minutes = page.getByRole("navigation", { name: "Minutes" }).getByRole("button");
      await expect(minutes).toHaveCount(3);
      await minutes.first().click();
      await expect(minutes.first()).toHaveAttribute("aria-pressed", "true");

      const replace = page.getByRole("button", { name: /^Replace / }).first(), gone = (await replace.getAttribute("aria-label"))!;
      await replace.click();
      const box = page.getByRole("dialog");
      await look("3-replace");
      await box.locator("button").first().click();
      await box.getByRole("button", { name: /My gym does not have it/ }).click();
      await expect(box).toBeHidden();
      await expect(page.getByRole("button", { name: gone, exact: true })).toHaveCount(0);

      const all = page.getByRole("region", { name: "All workouts" });
      await all.getByRole("listitem").filter({ hasNotText: "Next" }).first().getByRole("button").click();
      await expect(page.getByText("Another workout of your plan")).toBeVisible();
      expect(await h1.textContent()).not.toBe(first);

      await page.getByRole("button", { name: "Change my plan" }).click();
      await page.getByRole("button", { name: "Pounds" }).click();
      await page.getByRole("button", { name: "Show me the plan" }).last().click();
      await expect(page.getByText(/\d lb/).filter({ visible: true }).first()).toBeVisible(PLANNED);
      await expect(page.getByText(/\d kg/)).toHaveCount(0);
      expect.soft(errors, "errors on the page").toEqual([]);
    });
  }
}

test("somebody without a workout in Hevy gets a plan too", async ({ page }) => {
  await server(page);
  await planner(page, []);
  await page.goto("/try/plan");
  await expect(page.getByText("Hevy has no workout of yours")).toBeVisible();
  await page.getByRole("button", { name: "Show me the plan" }).first().click();
  await expect(page.getByText("Your choice").first()).toBeVisible(PLANNED);
  await page.screenshot({ path: "test-results/demo/pictures/tryplan-4-new.png", fullPage: true });
});

test("the plan leads to the sign-in when nobody is signed in", async ({ page }) => {
  await page.goto("/try/plan");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("First sign in with Hevy");
  await page.getByRole("link", { name: "Go to the sign-in" }).click();
  await expect(page).toHaveURL(/\/try$/);
});
