/**
 * The search over Garmin's exercise names, and what the keys do in its list. Nothing here imports the
 * list itself, which is large and is loaded only when somebody uses the field.
 */
export interface GarminExercise {
  category: number;
  subcategory: number;
  name: string;
  group: string;
}

/** How many exercises the open list shows. Writing more of a name brings the others up. */
export const SHOWN = 50;

const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * The exercises that have every word of `query` in their name or their group, in any order and in
 * any case. "pushup" finds "Push Up" too. The name as it was written comes first, then the names
 * that begin with it, then the ones that hold all words, then the ones that need the group. Among
 * equals, a name with more of the words as whole words comes first.
 */
export function searchExercises(all: readonly GarminExercise[], query: string): GarminExercise[] {
  const wanted = plain(query);
  const words = wanted ? wanted.split(" ") : [];
  const holds = (text: string) => {
    const joined = text.replaceAll(" ", "");
    return words.every((w) => text.includes(w) || joined.includes(w));
  };
  const found: Array<{ e: GarminExercise; rank: number; whole: number }> = [];
  for (const e of all) {
    const name = plain(e.name);
    if (!holds(`${name} ${plain(e.group)}`)) continue;
    // Spaces do not count here, so "Push Up" is an exact match for "pushup".
    const [bare, asked] = [name.replaceAll(" ", ""), wanted.replaceAll(" ", "")];
    const rank = !wanted || bare === asked ? 0 : bare.startsWith(asked) ? 1 : holds(name) ? 2 : 3;
    const own = name.split(" ");
    found.push({ e, rank, whole: words.filter((w) => own.includes(w)).length });
  }
  return found
    .sort((a, b) => a.rank - b.rank || b.whole - a.whole || (wanted ? a.e.name.length - b.e.name.length : 0) || a.e.name.localeCompare(b.e.name) || a.e.group.localeCompare(b.e.group))
    .map((f) => f.e);
}

export interface ListState {
  open: boolean;
  /** The place of the marked line, or -1 when none is. */
  active: number;
}

export interface KeyAnswer extends ListState {
  /** The line to take. */
  take?: number;
  /** Escape on a closed list empties what was written. */
  clear?: boolean;
  /** The key is used up, so the page and the form do not get it. */
  used: boolean;
}

/** What one key does in the list, which has `count` lines. */
export function keyInList(key: string, { open, active }: ListState, count: number): KeyAnswer {
  if (key === "ArrowDown" || key === "ArrowUp") {
    const down = key === "ArrowDown";
    if (!open) return { open: true, active: down ? 0 : count - 1, used: true };
    if (count === 0) return { open, active: -1, used: true };
    return { open, active: down ? (active + 1) % count : active <= 0 ? count - 1 : active - 1, used: true };
  }
  if (key === "Enter" && open) {
    return active >= 0 && active < count ? { open: false, active: -1, take: active, used: true } : { open, active, used: true };
  }
  if (key === "Escape") return open ? { open: false, active: -1, used: true } : { open: false, active: -1, clear: true, used: false };
  if (key === "Tab") return { open: false, active: -1, used: false };
  return { open, active, used: false };
}

/** What the user chose on Garmin, and what is written in the search field. */
export interface Pick {
  category: number;
  /** The number as the number field holds it. */
  sub: string;
  /** What is written in the search field and not yet chosen, or null. */
  query: string | null;
  /** True after a choice in the list or in the number fields, and for a name that already has one. */
  chosen: boolean;
}

/** What stops a save, or null. */
export function pickProblem(pick: Pick): string | null {
  if (pick.query?.trim()) return "Choose an exercise in the list, or empty the search field.";
  if (pick.query !== null || !pick.chosen) return "Choose the exercise on Garmin first.";
  return null;
}
