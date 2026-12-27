import type { ExercisesData, SettingsData, StartData, WorkoutData, WorkoutsData } from "../src/lib/api";
import type { Column, DrawnState } from "../../web/lib/look/drawings";

/**
 * The example data behind the pictures of the app (.github/workflows/app-pictures.yml). Everything here
 * is invented. The dates are fixed, so two runs show the same text and only the look can differ.
 *
 * The type check compares each answer with the type the app reads it as, and
 * web/app/api/phone-app.test.ts with what the server really sends. What each field of `screens` means
 * stands in app-pictures/pictures.mjs of soma-style.
 */

/** A workout from its exercises, each a list of weights with the same number of repetitions. */
function column(id: string, name: string, day: string, state: DrawnState, exercises: { reps: number; kg: number[] }[]): Column {
  const sets = exercises.flatMap((x, e) => x.kg.map((kg) => ({ e, kg, reps: x.reps, secs: null })));
  const lifted = sets.reduce((sum, s) => sum + s.kg * s.reps, 0);
  const word = { garmin: "on Garmin", waits: "waits", failed: "not on Garmin", left: "left out", next: "in the calendar", plan: "in your plan" }[state];
  return {
    id,
    href: state === "next" ? null : `/workouts/${id}`,
    name,
    fullName: name,
    day,
    state,
    word,
    sets,
    value: sets.length ? `${Math.max(...sets.map((s) => s.kg))} kg` : null,
    lifted: lifted || null,
    liftedText: lifted ? `${lifted.toLocaleString("en-US")} kg` : null,
  };
}

const push = [{ reps: 8, kg: [60, 80, 82.5, 80] }, { reps: 10, kg: [50, 55, 55] }, { reps: 12, kg: [24, 26, 26] }, { reps: 12, kg: [30, 32.5] }];
const pull = [{ reps: 5, kg: [90, 110, 120] }, { reps: 10, kg: [55, 60, 60] }, { reps: 12, kg: [18, 18, 20] }];
const legs = [{ reps: 6, kg: [80, 100, 110, 110] }, { reps: 10, kg: [140, 160, 160] }, { reps: 12, kg: [45, 50, 50] }];
const columns: Column[] = [
  column("example-7", "Pull day", "Wed 11 Mar", "garmin", pull),
  column("example-5", "Upper body", "Fri 13 Mar", "failed", push.slice(0, 2)),
  column("example-6", "Leg day", "Mon 16 Mar", "garmin", legs),
  column("example-3", "Pull day", "Wed 18 Mar", "garmin", pull),
  column("example-2", "Push day", "Fri 20 Mar", "garmin", push),
  column("example-1", "Leg day", "Sun 22 Mar", "waits", legs),
  column("example-9", "Push day", "Tue 24 Mar", "next", push),
];

const start = {
  title: "Upper body did not reach Garmin",
  under: "The workout is safe in Hevy, and nothing is lost. Touch the red mountain's name to see what went wrong.",
  columns,
  newest: "example-1",
  sync: { connected: true, waiting: 1 },
  way: {
    title: "How a workout gets to Garmin",
    steps: [
      { title: "You finish a workout in Hevy", text: "Every set becomes a mountain, and more weight makes it higher." },
      { title: "hevy2garmin fetches it", text: "It does that on its schedule, or when you press Sync now." },
      { title: "The exercises get Garmin's names", text: "It knows 438 names from Hevy." },
      { title: "Heart rate and calories come in", text: "Your watch has the heart rate, and hevy2garmin counts the calories from it. Without one it takes 90 beats a minute." },
      { title: "hevy2garmin puts it on Garmin", text: "There the workout gets its snow." },
    ],
    states: [
      { state: "waits", text: "Yellow means that it waits in Hevy." },
      { state: "garmin", text: "Snow means that it is on Garmin." },
      { state: "failed", text: "Red means that it did not arrive. Open it on the website and send it again." },
    ],
    after: "On the website you choose the names that it does not know, and you can switch the heart rate off.",
  },
} satisfies StartData;

const workouts = {
  title: "What you lifted",
  under: "One plate is 500 kg, and an empty tower is a workout that is still ahead.",
  columns,
  plate: 500,
  facts: [
    { name: "On Garmin", value: "128" },
    { name: "In the last 7 days", value: "3" },
    { name: "Waiting", value: "1" },
    { name: "Added by you", value: "4" },
    { name: "Left out", value: "2" },
    { name: "Routines on Garmin", value: "5" },
  ],
  listUnder: "Touch one to see its sets.",
  list: [
    ...columns.filter((c) => c.state !== "next").reverse().map((c) => ({ id: c.id, name: c.name, day: c.day, state: c.state, word: c.word, value: c.value })),
    { id: "example-4", name: "Stretching after a very long day with a name that does not fit", day: "Tue 10 Mar", state: "left", word: "left out", value: null },
  ],
} satisfies WorkoutsData;

const workout = {
  title: "Push day",
  under: "Fri 20 Mar, on Garmin.",
  sets: columns[4].sets,
  state: "garmin",
  value: "82.5 kg",
  cloud: null,
  problem: null,
  facts: [
    { name: "Heaviest set", value: "82.5 kg" },
    { name: "Sets", value: "12" },
    { name: "Lifted", value: "5,682 kg" },
    { name: "Calories", value: "412" },
    { name: "Average heart rate", value: "118" },
  ],
  exercises: [
    { title: "Bench Press (Barbell)", sets: [{ text: "60 kg × 8", warmup: true }, { text: "80 kg × 8", warmup: false }, { text: "82.5 kg × 8", warmup: false }, { text: "80 kg × 8", warmup: false }] },
    { title: "Overhead Press (Barbell)", sets: [{ text: "50 kg × 10", warmup: false }, { text: "55 kg × 10", warmup: false }, { text: "55 kg × 10", warmup: false }] },
    { title: "Incline Bench Press (Dumbbell)", sets: [{ text: "24 kg × 12", warmup: false }, { text: "26 kg × 12", warmup: false }, { text: "26 kg × 12", warmup: false }] },
    { title: "Triceps Pushdown", sets: [{ text: "30 kg × 12", warmup: false }, { text: "32.5 kg × 12", warmup: false }] },
  ],
  heart: Array.from({ length: 60 }, (_, i) => Math.round(112 + 22 * Math.sin(i / 3.1) + i / 4)),
} satisfies WorkoutData;

const best = (kg: number, reps: number) => ({ e: 0, kg, reps, secs: null });
const exercises = {
  title: "Your exercises",
  under: "Each mountain is the best set of one exercise. The words under it say what Garmin calls it.",
  peaks: [
    { name: "Leg Press (Machine)", best: best(160, 10), value: "160 kg", garmin: "Squat" },
    { name: "Deadlift (Barbell)", best: best(120, 5), value: "120 kg", garmin: "Deadlift" },
    { name: "Squat (Barbell)", best: best(110, 6), value: "110 kg", garmin: "Squat" },
    { name: "Bench Press (Barbell)", best: best(82.5, 8), value: "82.5 kg", garmin: "Bench press" },
    { name: "Sled Drag", best: best(70, 12), value: "70 kg", garmin: null },
    { name: "Bent Over Row (Barbell)", best: best(60, 10), value: "60 kg", garmin: "Row" },
  ],
  own: [
    { name: "Sled Push", value: "Total body" },
    { name: "Landmine Press", value: "Shoulder press" },
  ],
  builtin: 438,
} satisfies ExercisesData;

const settings = {
  title: "Settings",
  under: "Hevy and Garmin are connected. The next sync is at about 18:30.",
  connections: [
    { name: "Hevy", connected: true },
    { name: "Garmin", connected: true },
  ],
  version: "1234567, main",
} satisfies SettingsData;

/** What the server sends to the app, one answer for each screen. */
export const phone: Record<string, unknown> = {
  "/api/phone/start": start,
  "/api/phone/workouts": workouts,
  "/api/phone/workout": workout,
  "/api/phone/exercises": exercises,
  "/api/phone/settings": settings,
};

interface Question {
  headers: Record<string, string | undefined>;
  body: { password?: string } | null;
}
/** The cookie of the sign-in. The phone has to keep it and send it back, as it does with a real server. */
const COOKIE = "h2g_session=example";
const only = (answer: unknown) => (question: Question) => (question.headers.cookie?.includes(COOKIE) ? { body: answer } : { status: 401, body: { error: "Unauthorized" } });

export const answers: Record<string, unknown> = {
  ...Object.fromEntries(Object.entries(phone).map(([path, answer]) => [path, only(answer)])),
  "/api/login": ({ body }: Question) =>
    body?.password === "example"
      ? { headers: { "Set-Cookie": `${COOKIE}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Strict` }, body: { ok: true, next: "/dashboard" } }
      : { status: 401, body: { error: "Incorrect password" } },
  "/api/logout": { ok: true },
  // One sync of the one workout that waits.
  "/api/sync-one": only({ status: "synced", remaining: 0, workout: { title: "Leg day" } }),
  "/api/sync-run": only({ ok: true }),
};

const password = { into: "Your password", type: "example", shows: ["Your password"] };

export const screens = [
  { name: "1-sign-in", shows: ["The address of your hevy2garmin", "http://10.0.2.2:3472", "Your password"], pages: 2 },
  { name: "1-sign-in-without-a-password", tab: "Sign in", shows: ["This is not the password of your hevy2garmin"] },
  { name: "1-sign-in-with-the-password", ...password },
  { name: "2-start", tab: "Sign in", shows: ["Upper body did not reach Garmin", "Today", "82.5", "Sync now"], pages: 4 },
  { name: "3-sync", tab: "Sync now", shows: ["Send your workouts to Garmin", "One workout waits in Hevy"] },
  { name: "3-sync-done", tab: "Send all that wait", shows: ["1 sent, 0 still wait", "All caught up"] },
  { name: "3-sync-closed", tab: "Close", shows: ["Upper body did not reach Garmin"] },
  { name: "4-workouts", tab: "Workouts", shows: ["What you lifted", "On Garmin", "128"], pages: 2 },
  { name: "5-exercises", tab: "Exercises", shows: ["Leg Press (Machine)", "no name on Garmin"] },
  { name: "6-settings", tab: "Settings", shows: ["The next sync is at about 18:30", "Connected"], pages: 2 },
  { name: "7-workout", link: "workout/example-2", shows: ["Push day", "82.5 kg", "Heaviest set"], pages: 2 },
  { name: "7-back-from-a-workout", back: true, shows: ["The next sync is at about 18:30"] },
  // It starts the app again, which has to be signed in still.
  { name: "8-large-letters", tab: "Start", letters: 2, shows: ["Upper body did not reach Garmin", "Sync now"] },
  { name: "9-settings", tab: "Settings", shows: ["Sign out"] },
  { name: "9-signed-out", row: "Sign out", shows: ["The address of your hevy2garmin", "http://10.0.2.2:3472"] },
  { name: "9-sign-in-with-the-password", ...password },
  { name: "9-signed-in", tab: "Sign in", shows: ["Upper body did not reach Garmin"] },
];

/** One round of the moving picture takes 18 seconds. In the pictures above it stands still. */
export const films = [{ name: "10-the-way-to-garmin", tab: "Start", shows: ["Upper body did not reach Garmin"], swipes: 3, seconds: 22 }];

export const failing = { name: "11-error", shows: ["No answer from your server", "Change the address"] };
