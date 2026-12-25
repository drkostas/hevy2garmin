import { afterEach, describe, expect, it, vi } from "vitest";
import type { DrawnWorkout, PlannedWorkout } from "../drawn-workouts";
import { columnOf, columnsOf } from "./columns";
import { problemOf } from "./problem";
import { startWords, type StartFacts } from "./start-words";
import { bestText, cadence, dayText, liftedText, nextSync, plannedDay, setText, shortName, timeText } from "./words";

const NOW = new Date("2026-12-24T12:00:00Z");
const workout = (over: Partial<DrawnWorkout> = {}): DrawnWorkout => ({
  id: "w1",
  title: "Push Day A",
  when: "2026-12-23T22:30:00Z",
  state: "garmin",
  exercises: [{ title: "Bench Press", sets: [{ kg: 80, reps: 5, secs: null, metres: null, warmup: false }] }],
  syncedAt: null,
  resyncedAt: null,
  calories: null,
  heart: null,
  garminId: "4242",
  problem: null,
  kind: "terminal",
  status: "success",
  ...over,
});
const planned = (over: Partial<PlannedWorkout> = {}): PlannedWorkout => ({ ...workout({ id: "p1", title: "Legs", state: "next", kind: "none", status: "next" }), day: "2026-12-26", ...over });

describe("a day in words", () => {
  it("is the day in the zone of the user", () => {
    expect(dayText("2026-12-23T22:30:00Z", "UTC", NOW)).toBe("Wed 23 Dec");
    expect(dayText("2026-12-23T22:30:00Z", "Pacific/Kiritimati", NOW)).toBe("Thu 24 Dec");
  });
  it("has its year when it is another one", () => {
    expect(dayText("2025-09-02T10:00:00Z", "UTC", NOW)).toBe("Tue 2 Sep 2025");
  });
  it("is empty when nobody knows it", () => {
    expect(dayText(null, "UTC", NOW)).toBe("");
    expect(dayText("soon", "UTC", NOW)).toBe("");
  });
  it("no zone moves the day of a planned workout", () => {
    expect(plannedDay({ day: "2026-12-26" }, NOW)).toBe("Sat 26 Dec");
  });
});

describe("the days of a routine", () => {
  it.each([
    [["2026-12-25"], "Once"],
    [["2026-12-25", "2027-01-01", "2027-01-08"], "Every Friday, 3 weeks"],
    [["2026-12-25", "2026-12-28"], "2 days"],
  ])("%j is %s", (days, text) => expect(cadence(days)).toBe(text));
});

describe("sets in words", () => {
  const set = { kg: null, reps: null, secs: null, metres: null };
  it.each([
    [{ ...set, kg: 82.5, reps: 6 }, "82.5 kg \u00d7 6"],
    [{ ...set, reps: 12 }, "12 times"],
    [{ ...set, secs: 75 }, "75 s"],
    [{ ...set, metres: 2000, secs: 540 }, "2 km, 9 min"],
    [{ ...set, kg: 24, metres: 40 }, "24 kg, 40 m"],
    [{ ...set, kg: 0, reps: 0 }, "done"],
  ])("%j", (s, text) => expect(setText(s, "kg")).toBe(text));
  it("uses the unit of the user", () => {
    expect(setText({ ...set, kg: 100, reps: 5 }, "lb")).toBe("220.5 lb \u00d7 5");
    expect(liftedText(5000, "lb")).toBe("11,023 lb");
  });
  it("a workout without weights has its longest set", () => {
    expect(bestText({ kind: "reps", value: 15 }, "kg")).toEqual({ value: "15 times", name: "Most in one set" });
    expect(bestText({ kind: "secs", value: 90 }, "kg")).toEqual({ value: "90 s", name: "Longest set" });
    expect(bestText(null, "kg")).toBeNull();
  });
  it("a long time has hours", () => expect([timeText(119), timeText(3000), timeText(5400)]).toEqual(["119 s", "50 min", "1 h 30 min"]));
});

describe("a name in a narrow column", () => {
  it.each([
    ["Push Day A", "Push Day A"],
    ["Push day A \u2014 Chest and triceps", "Push day A"],
    ["Upper body strength and conditioning", "Upper body strength and conditioning"],
    ["  ", "Workout"],
  ])("%s", (title, name) => expect(shortName({ title })).toBe(name));
});

describe("when the next sync runs", () => {
  const plan = { serverSchedule: null, enabled: true, intervalMinutes: 120, lastRun: "2026-12-24T11:00:00Z", timeZone: "UTC" };
  it("counts from the last one", () => expect(nextSync(plan, NOW)).toEqual({ sentence: "The next sync is at about 13:00.", at: "13:00" }));
  it("gives no time that is over", () => expect(nextSync({ ...plan, lastRun: "2026-12-24T08:00:00Z" }, NOW).at).toBeNull());
  it("gives no time before the first sync", () => expect(nextSync({ ...plan, lastRun: null }, NOW).at).toBeNull());
  it("asks for a press when nothing syncs by itself", () => expect(nextSync({ ...plan, enabled: false }, NOW).sentence).toBe("Press Sync now to send it."));
  it("says what the server does", () => expect(nextSync({ ...plan, serverSchedule: "every 30 minutes" }, NOW).sentence).toBe("This server syncs every 30 minutes."));
});

describe("what went wrong", () => {
  it.each([
    ["HTTP 429 Too Many Requests", "Garmin asked"],
    ["Garmin login expired (401)", "Garmin wants"],
    ["upload consent is missing", "Garmin wants"],
    ["Hevy API error: 500", "Hevy"],
    ["fetch failed", "Garmin"],
    ["something new", "Garmin"],
  ])("%s", (text, line) => expect(problemOf("failed", text).lines[0]).toBe(line));
  it("an upload that nobody knows about is not called a failure", () => {
    expect(problemOf("needs_review", "HTTP 429").lines).toEqual(["Nobody knows", "if it arrived"]);
  });
});

describe("workouts as columns", () => {
  const voice = { unit: "kg" as const, timeZone: "UTC" };
  it("go from the oldest to the ones ahead", () => {
    const all = columnsOf([workout({ id: "new" }), workout({ id: "old" })], [planned()], voice, NOW);
    expect(all.map((c) => c.id)).toEqual(["old", "new", "p1"]);
    expect(all.map((c) => c.word)).toEqual(["on Garmin", "on Garmin", "in the calendar"]);
    expect(all[2]).toMatchObject({ href: null, day: "Sat 26 Dec" });
  });
  it("one without its sets has its calories instead", () => {
    expect(columnOf(workout({ exercises: [], calories: 1412 }), voice, NOW)).toMatchObject({ value: "1,412 kcal", lifted: null, sets: [] });
    expect(columnOf(workout({ exercises: [] }), voice, NOW).value).toBeNull();
  });
  it("one that the user added says so", () => expect(columnOf(workout({ status: "manual" }), voice, NOW).word).toBe("added by you"));
});

describe("the title of the start page", () => {
  const facts = (over: Partial<StartFacts> = {}): StartFacts => ({
    workouts: [workout()],
    planned: [],
    waiting: 0,
    voice: { unit: "kg", timeZone: "UTC" },
    plan: { serverSchedule: null, enabled: false, intervalMinutes: 120, lastRun: null },
    hevyConnected: true,
    garminConnected: true,
    ...over,
  });
  afterEach(() => void vi.useRealTimers());

  it("everything arrived", () => expect(startWords(facts())).toEqual({ title: "Your workouts", under: "Everything is on Garmin." }));
  it("names the next one by its weekday, and by its date when it is far", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    expect(startWords(facts({ planned: [planned()] })).under).toBe("Everything is on Garmin. The next one is Legs on Saturday.");
    expect(startWords(facts({ planned: [planned({ day: "2027-01-09" })] })).under).toMatch(/Legs on Sat 9 Jan 2027\.$/);
  });
  it("a failed one comes before everything else", () => {
    const failed = workout({ id: "f", state: "failed", status: "failed", kind: "pending" });
    expect(startWords(facts({ workouts: [failed, workout()], waiting: 3 })).title).toBe("Push Day A did not reach Garmin");
    expect(startWords(facts({ workouts: [failed, { ...failed, id: "g" }] })).title).toBe("2 workouts did not reach Garmin");
  });
  it("one that waits has its name, and several have their number", () => {
    const waits = workout({ state: "waits", kind: "none", status: "waits" });
    expect(startWords(facts({ workouts: [waits], waiting: 1 }))).toEqual({ title: "Push Day A waits", under: "It is in Hevy and not on Garmin yet. Press Sync now to send it." });
    expect(startWords(facts({ workouts: [waits], waiting: 12 })).title).toBe("12 workouts wait");
  });
  it("says which app is not connected", () => {
    expect(startWords(facts({ garminConnected: false })).under).toMatch(/^Garmin is not connected\./);
    expect(startWords(facts({ workouts: [], hevyConnected: false, garminConnected: false }))).toMatchObject({ title: "No workouts yet" });
  });
  it("a new user learns what to do", () => expect(startWords(facts({ workouts: [] })).under).toBe("Finish one in Hevy, and it becomes a mountain here."));
});
