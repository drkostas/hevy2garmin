import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import type { Column, DrawnState, ExercisePeak } from "../../../web/lib/look/drawings";
import type { DrawnSet } from "../../../web/lib/look/mountains";
import type { WayWords } from "../../../web/lib/look/way-picture";
import { errorText } from "./error-text";
import { ask as askServer, kept } from "./server";

/**
 * What the app reads from a hevy2garmin server, the one in web/. The words and numbers are made on the
 * server (web/lib/look/phone.ts), and the app draws them. web/app/api/phone-app.test.ts keeps the example
 * data of the app equal to the server's answers.
 */
export interface Fact {
  name: string;
  value: string;
}

export interface StartData {
  title: string;
  under: string;
  /** From the oldest to the ones ahead. */
  columns: Column[];
  newest: string | null;
  /** Whether Hevy and Garmin are connected, and how many workouts wait in Hevy. */
  sync: { connected: boolean; waiting: number };
  /** What stands under the picture that shows how a workout gets to Garmin. */
  way: WayWords & { after: string };
}

export interface ListedWorkout {
  id: string;
  name: string;
  day: string;
  state: DrawnState;
  word: string;
  value: string | null;
}

export interface WorkoutsData {
  title: string;
  under: string;
  columns: Column[];
  /** How many kilograms one plate stands for. */
  plate: number;
  facts: Fact[];
  listUnder: string;
  list: ListedWorkout[];
}

export interface WorkoutData {
  title: string;
  under: string;
  sets: DrawnSet[];
  state: DrawnState;
  value: string | null;
  cloud: { kind: "snow" | "thunder"; lines: [string, string] } | null;
  problem: { sentence: string; wrote: string | null } | null;
  facts: Fact[];
  exercises: { title: string; sets: { text: string; warmup: boolean }[] }[];
  heart: number[] | null;
}

export interface ExercisesData {
  title: string;
  under: string;
  peaks: ExercisePeak[];
  own: Fact[];
  /** How many names come with hevy2garmin. */
  builtin: number;
}

export interface SettingsData {
  title: string;
  under: string;
  connections: { name: string; connected: boolean }[];
  version: string;
}

/** After this long an answer is asked for again when somebody comes back to the app. */
const FRESH_MS = 60_000;

export interface Reading<T> {
  data: T | null;
  /** Why the last question got no answer. `data` can still hold the answer from before. */
  error: string | null;
  /** The server answered, and what was asked for does not exist. */
  missing?: boolean;
  asking: boolean;
  again: () => void;
}

/** One screen's answer. It is asked for when the screen opens, on a pull, and after some time away. */
export function useScreen<T>(path: string): Reading<T> {
  const [state, setState] = useState<Omit<Reading<T>, "again">>(() => ({ data: (kept.get(path)?.data as T | undefined) ?? null, error: null, asking: true }));
  /** The number of the newest question. An answer to an older one, or for a closed screen, is worthless. */
  const newest = useRef(0);

  const ask = useCallback(async () => {
    const mine = ++newest.current;
    const tell = (next: (now: Omit<Reading<T>, "again">) => Omit<Reading<T>, "again">) => mine === newest.current && setState(next);
    try {
      const { ok, status, data } = await askServer(`/api/phone/${path}`);
      if (!ok || data === null) {
        tell((now) => ({ ...now, error: errorText(status, data), missing: status === 404, asking: false }));
        return;
      }
      kept.set(path, { data, at: Date.now() });
      tell(() => ({ data: data as T, error: null, asking: false }));
    } catch {
      tell((now) => ({ ...now, error: "Nothing answers there at the moment.", missing: false, asking: false }));
    }
  }, [path]);

  useEffect(() => {
    const question = newest;
    void ask();
    const back = AppState.addEventListener("change", (to) => {
      if (to === "active" && Date.now() - (kept.get(path)?.at ?? 0) > FRESH_MS) void ask();
    });
    return () => {
      question.current++;
      back.remove();
    };
  }, [ask, path]);

  const again = useCallback(() => {
    setState((now) => ({ ...now, asking: true }));
    void ask();
  }, [ask]);
  return { ...state, again };
}
