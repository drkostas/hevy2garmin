/**
 * The gym plan of one user, kept in whatever store the app has. `hevy2garmin/planner` plans, and this part remembers:
 * the plan, a draft that the user has not taken yet, and the routines in Hevy that belong to it.
 *
 * The app gives a `PlanHost`, which reads and writes four values and knows where the workouts and the runs are. So the
 * website of hevy2garmin and any other app show the same plan and follow the same rules.
 */
import { HevyAuthError, type HevyClient } from "../hevy";
import { isHard, legsLater, makeRoutine, progress, replaceLift, replacements, rulesWith, swapReasons, takeLighter, today, type HevyWorkout, type Lift, type SportSession, type SwapReason, type Today, type Wishes } from "../planner";
import { lengthsOf, sendSlot, slotsOf, toHevy, usualOf, type NextState, type Plan, type SlotState, type WeightUnit } from "./routines";
import { didSport, untilText } from "./sports";

export * from "./routines";
export * from "./sports";
/** The same as in `hevy2garmin/planner`, for an app that needs nothing else from there and would load the planner twice. */
export { replacements } from "../planner";

/** Only these words reach a page. The error's own text stays out, because it can hold a part of the request. */
export type Problem = "refused" | "silent" | "reading" | "off";
export const problemOf = (err: unknown): "refused" | "silent" => (err instanceof HevyAuthError ? "refused" : "silent");

/** The workouts the oldest first, when Hevy was last asked, and why they may be old. */
export interface PlanLog { log: HevyWorkout[]; at: string | null; problem: Problem | null }

/** `plan` is the plan, `draft` one that the user has not taken yet, `hevy` the routines in Hevy, `exercises` Hevy's ids of the exercises. */
export type PlanKey = "plan" | "draft" | "hevy" | "exercises";

export interface PlanHost {
  /** The value, or null when there is none. */
  read(key: PlanKey): Promise<unknown>;
  /** Null removes the value. */
  write(key: PlanKey, value: unknown): Promise<unknown>;
  /** The workouts since some months before `made`, when the plan was made. With `asked`, Hevy is asked for new ones now. */
  log(made: string, asked: boolean): Promise<PlanLog>;
  /** The runs and the other sports, the ones for the legs or all of them. Null means that they could not be read. */
  sessions(): Promise<SportSession[] | null>;
  /** The client with the user's key, or null without one. */
  client(): Promise<Pick<HevyClient, "createRoutine" | "updateRoutine" | "getAllRoutines" | "getExerciseTemplates"> | null>;
  unit?(): Promise<WeightUnit>;
  /** The time zone for the sentences in Hevy. */
  zone?(): Promise<string | undefined>;
  /** For an app whose parts run in more than one process: runs `work` while no other process does. */
  alone?<T>(work: () => Promise<T>): Promise<T>;
}

export interface PlanView {
  unit: WeightUnit;
  today: Today; next: number; minutes: number; /** The lengths to choose from. */ lengths: number[]; /** The one that needs no choice. */ usual: number; row: { name: string; last: string | null; /** What it has now, for its picture. */ lifts: Today["lifts"] }[]; logAt: string | null; problem: Problem | null;
  /** Set when a run or another sport moved the legs. `legs` is the workout that waits. */
  moved: { legs: number; did: string; minutes: number; at: string; until: string } | null;
  /** The runs could not be read, so the plan does not know about them. */
  noSports: boolean;
  /** The routines in Hevy, or null when this is not switched on. */
  hevy: { ready: string[]; gone: string[]; /** Routines of an earlier plan, which only the user can delete. */ old: string[]; failed: boolean } | null;
}

function hevyOf(state: NextState | null, titles: string[]): PlanView["hevy"] {
  if (!state?.on) return null;
  const of = (t: string) => state.routines?.[t];
  return { ready: titles.filter((t) => of(t)?.id), gone: titles.filter((t) => of(t)?.gone), old: Object.keys(state.routines ?? {}).filter((t) => of(t)?.id && !titles.includes(t)), failed: !!state.failed };
}

const forLegs = (sessions: SportSession[] | null): SportSession[] => (sessions ?? []).filter((s) => didSport(s.sport));

/** What a page shows, from values alone. */
export function viewOf(routine: Plan, { log, at, problem }: PlanLog, sessions: SportSession[] | null, state: NextState | null, unit: WeightUnit, options: { minutes?: number; workout?: number } = {}, now = new Date().toISOString()): PlanView {
  const p = progress(routine, log), moved = legsLater(routine, log, forLegs(sessions), now), next = moved?.workout ?? p.next, usual = usualOf(routine), minutes = options.minutes ?? usual;
  const workout = options.workout !== undefined && routine.workouts[options.workout] ? options.workout : next;
  return {
    unit, lengths: lengthsOf(routine), usual, today: today(routine, log, { now, minutes, workout }), next, minutes, row: routine.workouts.map((w, i) => ({ name: w.name, last: p.last[i] ?? null, lifts: today(routine, log, { now, minutes, workout: i }).lifts })), logAt: at, problem,
    moved: moved && { legs: p.next, did: didSport(moved.after.sport)!, minutes: Math.round((Date.parse(moved.after.end) - Date.parse(moved.after.start)) / 60_000), at: moved.after.start, until: moved.until }, noSports: sessions === null,
    hevy: hevyOf(state, slotsOf(routine, p).map((s) => s.title)),
  };
}

/** What a page with the questions shows. */
export interface Questions {
  unit: WeightUnit;
  /** The answers that the present plan or the draft came from. */
  wishes: Wishes | null;
  /** The exercises of the user's recent workouts, the most frequent first. */
  exercises: string[];
  draft: Plan | null;
  hasPlan: boolean;
  problem: Problem | null;
}

const OFFERED = 24;

export const isReason = (x: unknown): x is SwapReason => typeof x === "string" && Object.hasOwn(swapReasons, x);

export type GymPlan = ReturnType<typeof gymPlan>;

export function gymPlan(host: PlanHost) {
  const read = async <T>(key: PlanKey): Promise<T | null> => ((await host.read(key)) as T | null | undefined) ?? null;
  const unitOf = async (): Promise<WeightUnit> => (await host.unit?.()) ?? "kg";
  const planLog = (plan: { made: string }, asked = false) => host.log(plan.made, asked);

  let queue: Promise<unknown> = Promise.resolve();
  /** Changes of the routines in Hevy run one after the other, so that two of them never create two routines. */
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const turn = () => (host.alone ? host.alone(work) : work()), run = queue.then(turn, turn);
    queue = run.catch(() => null);
    return run;
  };

  /** Hevy's ids of the exercises. They are read again only when a title is not among them. */
  async function exerciseIds(client: Pick<HevyClient, "getExerciseTemplates">, titles: string[]): Promise<Map<string, string>> {
    const known = await read<Record<string, string>>("exercises");
    if (known && titles.every((t) => Object.hasOwn(known, t))) return new Map(Object.entries(known));
    const all: Record<string, string> = {};
    for (let page = 1; ; page++) {
      const { exercise_templates = [], page_count } = await client.getExerciseTemplates(page);
      for (const e of exercise_templates) all[e.title] = e.id;
      if (!exercise_templates.length || page >= (page_count ?? 1)) break;
    }
    await host.write("exercises", all);
    return new Map(Object.entries(all));
  }

  /** Brings the routines in Hevy up to date. With `asked`, Hevy is asked for new workouts first. Gives false when that did not work. */
  const push = (asked = false): Promise<boolean> => inTurn(async () => {
    const state = await read<NextState>("hevy");
    if (!state?.on) return true;
    let latest = state;
    const save = (s: NextState) => { latest = s; return host.write("hevy", s); };
    try {
      const [routine, client] = await Promise.all([read<Plan>("plan"), host.client()]);
      if (!routine || !client) return false;
      const { log, problem } = await planLog(routine, asked);
      if (problem) return false; // an old log can name a workout that is already done
      const now = new Date().toISOString(), [sessions, unit] = await Promise.all([host.sessions(), unitOf()]);
      // The new weights matter more than the note about a run, so they go to Hevy also when the runs could not be read.
      const moved = legsLater(routine, log, forLegs(sessions), now), rules = rulesWith(routine.rules);
      const wait = moved && `You ${didSport(moved.after.sport)}, so do another workout before this one until ${untilText(moved.until, await host.zone?.())}.`;
      const days = slotsOf(routine, progress(routine, log)).map((s) => ({ ...s, day: today(routine, log, { now, minutes: s.minutes, workout: s.workout }) }));
      const ids = await exerciseIds(client, days.flatMap((d) => d.day.lifts.map((l) => l.title)));
      // Hevy puts a new routine above the older ones, so the last one is made first.
      for (const { title, day } of days.reverse()) {
        const keep = (s: SlotState) => save({ ...latest, routines: { ...latest.routines, [title]: s } });
        const old = latest.routines?.[title] ?? {}, done = await sendSlot(client, old, toHevy(title, day, ids, day.lifts.some((l) => isHard(l.name, rules)) ? wait : null, unit), keep);
        if (done !== old) await keep(done);
      }
      const titles = new Set(days.map((d) => d.title)), old = Object.entries(latest.routines ?? {}).filter(([t]) => !titles.has(t));
      if (old.length) { // routines of an earlier plan leave the list when the user has deleted them
        const there = new Set((await client.getAllRoutines()).map((r) => r.id)), gone = old.filter(([, s]) => !s.id || !there.has(s.id)).map(([t]) => t);
        if (gone.length) await save({ ...latest, routines: Object.fromEntries(Object.entries(latest.routines!).filter(([t]) => !gone.includes(t))) });
      }
      if (latest.failed) await save({ ...latest, failed: undefined });
      return true;
    } catch (err) {
      console.error(`The routines in Hevy are not up to date: ${problemOf(err)}`);
      await Promise.resolve(save({ ...latest, failed: true })).catch(() => null);
      return false;
    }
  });

  const offered = async (workout: number, from: string): Promise<Lift[]> => {
    const routine = await read<Plan>("plan");
    return routine?.workouts[workout] ? replacements(routine, (await planLog(routine)).log, workout, from) : [];
  };

  return {
    /** What the page shows, or null when there is no plan. */
    async load(options: { minutes?: number; workout?: number } = {}): Promise<PlanView | null> {
      const [routine, state, unit] = await Promise.all([read<Plan>("plan"), read<NextState>("hevy"), unitOf()]);
      if (!routine) return null;
      const [log, sessions] = await Promise.all([planLog(routine), host.sessions()]);
      return viewOf(routine, log, sessions, state, unit, options);
    },

    push,

    /** For a workout that Hevy has just reported, and for a scheduled sync. It never throws, so it never fails the sync. */
    async afterWorkout(): Promise<void> { await push(true).catch(() => null); },

    /** Creates the routines again that the user deleted in Hevy, after they changed their mind. */
    async restore(): Promise<boolean> {
      await inTurn(async () => {
        const state = await read<NextState>("hevy");
        if (state?.routines) await host.write("hevy", { ...state, routines: Object.fromEntries(Object.entries(state.routines).filter(([, s]) => !s.gone)) });
      });
      return push();
    },

    /** Switches the routines in Hevy on or off. Off changes nothing in Hevy, it only stops the updates. */
    async setOn(on: boolean): Promise<boolean> {
      await inTurn(async () => host.write("hevy", { ...(await read<NextState>("hevy")), on, failed: undefined }));
      return on ? push() : true;
    },

    async questions(): Promise<Questions> {
      const [plan, draft, unit] = await Promise.all([read<Plan>("plan"), read<Plan>("draft"), unitOf()]);
      const { log, problem } = await planLog({ made: new Date().toISOString() }), times = new Map<string, number>();
      for (const w of log) for (const e of w.exercises) times.set(e.title, (times.get(e.title) ?? 0) + 1);
      return { unit, wishes: draft?.wishes ?? plan?.wishes ?? null, exercises: [...times].sort((a, b) => b[1] - a[1]).slice(0, OFFERED).map(([t]) => t), draft, hasPlan: !!plan, problem };
    },

    /** Plans the workouts from the answers and keeps them as a draft. Gives the reason when that is not possible. The present plan stays as it is. */
    async makeDraft(wishes: Wishes): Promise<string | null> {
      const now = new Date().toISOString(), [plan, { log }] = await Promise.all([read<Plan>("plan"), planLog({ made: now })]);
      // What the user replaced for good in the present plan stays away from the next one too.
      const never = [...new Set([...(wishes.never ?? []), ...(plan?.never ?? [])])];
      const made = await makeRoutine({ ...wishes, never }, log, { now });
      if (!made.ok) return made.reason;
      await host.write("draft", { ...made.routine, wishes } satisfies Plan);
      return null;
    },

    /** Takes the draft as the plan. Gives false when there is none. */
    async takeDraft(): Promise<boolean> {
      const draft = await read<Plan>("draft");
      if (!draft) return false;
      await host.write("plan", { ...draft, made: new Date().toISOString() });
      await host.write("draft", null);
      await push();
      return true;
    },

    /** Exercises for the same muscles. */
    replacements: offered,

    /** Saves a replacement. The new exercise has to be one that the planner offers, so a request cannot put anything else into the plan. */
    async replace(workout: number, from: string, to: string, reason: SwapReason): Promise<boolean> {
      const lift = (await offered(workout, from)).find((l) => l.name === to);
      if (!lift) return false;
      await host.write("plan", replaceLift((await read<Plan>("plan"))!, workout, from, lift, reason, new Date().toISOString()));
      await push(); // when Hevy does not answer, the plan is still saved and the page says so
      return true;
    },

    /** Takes the lighter week that began at `from`, or trains as usual in it. Gives false when that week is not the present one. */
    async takeLighter(from: string, take: boolean): Promise<boolean> {
      const routine = await read<Plan>("plan");
      if (!routine || today(routine, (await planLog(routine)).log, { now: new Date().toISOString() }).lighter?.from !== from) return false;
      await host.write("plan", takeLighter(routine, from, take));
      await push();
      return true;
    },
  };
}
