/**
 * What the phone app in universal/ shows, one answer for each of its screens.
 *
 * The words and numbers are made here with the code of the website, so the app and the website never
 * say two different things and a new sentence needs no new app. The app only draws them.
 */
import { HEVY_TO_GARMIN } from "hevy2garmin";
import { loadGarminConnection, loadHevyConnection } from "../connections";
import { getDb } from "../db";
import { demoMode } from "../demo";
import { garminExercise } from "../garmin-categories";
import { getVersionInfo } from "../version";
import type { DrawnState } from "../drawn-workouts";
import { columnsOf } from "./columns";
import { split, type Column, type ExercisePeak } from "./drawings";
import { exercisesUnder, loadMappings, peaksOf } from "./exercises-page";
import { loadSyncPlan, loadVoice } from "./page-data";
import { loadStart } from "./start-page";
import { startWords } from "./start-words";
import { wayWords, type WayWords } from "./way-picture";
import { nextSync } from "./words";
import { loadOne, oneView, type OneView } from "./workout-page";
import { countFacts, lineOf, LISTED, loadAllWorkouts, towersOf } from "./workouts-page";

/** How many exercises of Hevy come with a name of Garmin. */
const BUILTIN = Object.keys(HEVY_TO_GARMIN).length;
/** The most columns in a picture of the app. */
const DRAWN = 7;

export interface Fact {
  name: string;
  value: string;
}

interface Screen {
  title: string;
  under: string;
}

export interface PhoneStart extends Screen {
  /** From the oldest to the ones ahead. */
  columns: Column[];
  newest: string | null;
  /** What stands under the picture that shows how a workout gets to Garmin. */
  way: WayWords & { after: string };
}

export interface PhoneWorkouts extends Screen {
  columns: Column[];
  /** How many kilograms one plate stands for. */
  plate: number;
  facts: Fact[];
  listUnder: string;
  list: Array<{ id: string; name: string; day: string; state: DrawnState; word: string; value: string | null }>;
}

export interface PhoneWorkout extends OneView {
  heart: number[] | null;
}

export interface PhoneExercises extends Screen {
  peaks: ExercisePeak[];
  own: Fact[];
  /** How many names come with hevy2garmin. */
  builtin: number;
}

export interface PhoneSettings extends Screen {
  connections: Array<{ name: string; connected: boolean }>;
  version: string;
}

/** The database did not answer, as opposed to answering with nothing. */
export class NoAnswer extends Error {}

/** The app only reads, so the sentences that ask for a button name the place where the button is. */
const inApp = (text: string): string => text.replace("Press Sync now to send it.", "Press Sync now on the website to send it.");
const NO_DATABASE = "No database is configured on the server (DATABASE_URL is unset), so nothing can be shown.";

async function start(): Promise<PhoneStart> {
  const data = await loadStart();
  if (data.dbDown) throw new NoAnswer();
  const { title, under } = startWords(data);
  const columns = columnsOf(data.workouts, data.planned, data.voice);
  return {
    title,
    under: data.dbConfigured ? inApp(under) : NO_DATABASE,
    columns: split(columns, DRAWN).shown,
    newest: data.workouts[0]?.id ?? null,
    way: {
      ...wayWords(BUILTIN, true),
      after: "On the website you choose the names that it does not know, and you can switch the heart rate off.",
    },
  };
}

async function workouts(): Promise<PhoneWorkouts> {
  const data = await loadAllWorkouts();
  if (data.dbDown) throw new NoAnswer();
  const { columns, plate, under } = towersOf(data);
  return {
    title: "What you lifted",
    under: data.dbConfigured ? under : NO_DATABASE,
    columns: split(columns, DRAWN).shown,
    plate,
    facts: countFacts(data.counts).map((f) => ({ name: f.name, value: f.value.toLocaleString("en-US") })),
    listUnder:
      data.workouts.length === 0
        ? "No workouts yet. Finish one in Hevy, and it stands here after the next sync."
        : data.workouts.length >= LISTED
          ? `The ${LISTED} newest ones. Touch one to see its sets.`
          : "Touch one to see its sets.",
    list: data.workouts.map((w) => {
      const line = lineOf(w, data.voice);
      return { id: line.id, name: line.name, day: line.day, state: line.state, word: line.word, value: line.best };
    }),
  };
}

async function workout(id: string): Promise<PhoneWorkout | null> {
  const data = await loadOne(id);
  if (data.state === "down") throw new NoAnswer();
  if (!data.workout) return null;
  const view = oneView(data.workout, data);
  const cloud = view.cloud?.lines[0] === "Press" ? { ...view.cloud, lines: ["Not on", "Garmin yet"] as [string, string] } : view.cloud;
  return { ...view, cloud, heart: data.heart };
}

async function exercises(): Promise<PhoneExercises> {
  const data = await loadMappings();
  if (data.dbDown) throw new NoAnswer();
  const peaks = peaksOf(data);
  return {
    title: "Your exercises",
    under: exercisesUnder(peaks),
    peaks,
    own: data.custom.map((m) => ({ name: m.hevy_name, value: garminExercise(m.category, m.subcategory) })),
    builtin: BUILTIN,
  };
}

async function settings(): Promise<PhoneSettings> {
  const info = getVersionInfo();
  const known = { title: "Settings", version: [info?.short, info?.ref].filter(Boolean).join(", ") || "unknown" };
  const words = (hevy: boolean, garmin: boolean, sync: string): PhoneSettings => ({
    ...known,
    under: hevy && garmin ? `Hevy and Garmin are connected. ${sync}` : "Connect both on the website, and your workouts go from Hevy to Garmin.",
    connections: [
      { name: "Hevy", connected: hevy },
      { name: "Garmin", connected: garmin },
    ],
  });
  if (demoMode()) return words(true, true, "This is an example, so nothing is sent.");
  let sql: ReturnType<typeof getDb>;
  try {
    sql = getDb();
  } catch {
    return { ...words(false, false, ""), under: NO_DATABASE };
  }
  const [hevy, garmin, plan, { timeZone }] = await Promise.all([loadHevyConnection(sql), loadGarminConnection(sql), loadSyncPlan(sql), loadVoice(sql)]);
  return words(hevy.connected, garmin.connected, inApp(nextSync({ ...plan, timeZone }).sentence));
}

export const SCREENS = { start, workouts, exercises, settings } as const;
export { workout as oneWorkout };
