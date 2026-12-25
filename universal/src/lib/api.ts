import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import type { Column, DrawnState, ExercisePeak } from "../../../web/lib/look/drawings";
import type { DrawnSet } from "../../../web/lib/look/mountains";

/**
 * What the app reads from a hevy2garmin server, the one in web/. EXPO_PUBLIC_API_URL names it for a
 * phone. The words and numbers are made on the server (web/lib/look/phone.ts), and the app draws them.
 * web/app/api/phone-app.test.ts keeps the example data of the app equal to the server's answers.
 */
export const API_BASE = (process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:3456").replace(/\/+$/, "");

/** Personal API token, for a server that keeps /api/* behind a sign-in. Empty in local development. */
const API_TOKEN = process.env.EXPO_PUBLIC_API_TOKEN;
const HEADERS: Record<string, string> = API_TOKEN ? { Authorization: `Bearer ${API_TOKEN}` } : {};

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

/** Answers from before, so a screen that opens again has something to show at once. */
const kept = new Map<string, { data: unknown; at: number }>();
/** After this long an answer is asked for again when somebody comes back to the app. */
const FRESH_MS = 60_000;

export interface Reading<T> {
  data: T | null;
  /** Why the last question got no answer. `data` can still hold the answer from before. */
  error: string | null;
  asking: boolean;
  again: () => void;
}

export function errorText(status: number, said: unknown): string {
  if (status === 401 || status === 403) return "The server did not accept the token of this app.";
  if (status === 404) return "The server does not know this screen, so it is older than the app. Update it and open this again.";
  const words = (said as { error?: unknown } | null)?.error;
  return typeof words === "string" ? words : `The server answered with error ${status}.`;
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
      const res = await fetch(`${API_BASE}/api/phone/${path}`, { headers: HEADERS });
      const said: unknown = await res.json().catch(() => null);
      if (!res.ok || said === null) {
        tell((now) => ({ ...now, error: errorText(res.status, said), asking: false }));
        return;
      }
      kept.set(path, { data: said, at: Date.now() });
      tell(() => ({ data: said as T, error: null, asking: false }));
    } catch {
      tell((now) => ({ ...now, error: `Nothing answers at ${API_BASE}.`, asking: false }));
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
