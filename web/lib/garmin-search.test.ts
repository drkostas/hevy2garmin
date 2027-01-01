import { describe, expect, it } from "vitest";
import { GARMIN_EXERCISES } from "./garmin-exercises";
import { keyInList, pickProblem, searchExercises, type GarminExercise } from "./garmin-search";

const e = (name: string, group: string, category = 0, subcategory = 0): GarminExercise => ({ name, group, category, subcategory });
const ALL = [e("Weighted Dead Bug", "Hip Stability", 11, 2), e("Dead Bug", "Hip Stability", 11, 1), e("Deadlift", "Deadlift", 8), e("Push Up", "Push Up", 22), e("Plank", "Plank", 19), e("Plank", "Yoga", 36)];
const names = (query: string) => searchExercises(ALL, query).map((x) => `${x.name}, ${x.group}`);

describe("the search over the names", () => {
  it("takes the words in any order and in any case", () => {
    const both = ["Dead Bug, Hip Stability", "Weighted Dead Bug, Hip Stability"];
    expect(names("dead bug")).toEqual(both);
    expect(names("BUG Dead")).toEqual(both);
  });

  it("puts whole words ahead of a shorter name that only holds the letters", () => {
    const both = [e("Deadbug", "Banded Exercises", 37), e("Dead Bug", "Hip Stability", 11, 1)];
    expect(searchExercises(both, "bug dead")[0].name).toBe("Dead Bug");
  });

  it("finds a word in the group too, and a name written as one word or with a hyphen", () => {
    expect(names("bug stability")).toHaveLength(2);
    expect(names("pushup")).toEqual(["Push Up, Push Up"]);
    expect(names("push-up")).toEqual(["Push Up, Push Up"]);
  });

  it("puts the name written as one word ahead of a longer one that has that word", () => {
    const both = [e("Pilates Pushup", "Push Up", 22, 1), e("Push Up", "Push Up", 22, 2)];
    expect(searchExercises(both, "pushup")[0].name).toBe("Push Up");
  });

  it("shows a name that two groups have with both", () => {
    expect(names("plank")).toEqual(["Plank, Plank", "Plank, Yoga"]);
    expect(names("plank yoga")).toEqual(["Plank, Yoga"]);
  });

  it("finds nothing when a word fits nowhere", () => {
    expect(names("dead zebra")).toEqual([]);
  });

  it("finds dead bug in Garmin's own list", () => {
    expect(searchExercises(GARMIN_EXERCISES, "bug dead")[0]).toMatchObject({ name: "Dead Bug", group: "Hip Stability", category: 11, subcategory: 1 });
  });
});

describe("the keys of the list", () => {
  it("opens with an arrow and goes round", () => {
    expect(keyInList("ArrowDown", { open: false, active: -1 }, 3)).toMatchObject({ open: true, active: 0, used: true });
    expect(keyInList("ArrowDown", { open: true, active: 2 }, 3)).toMatchObject({ active: 0 });
    expect(keyInList("ArrowUp", { open: true, active: 0 }, 3)).toMatchObject({ active: 2 });
    expect(keyInList("ArrowDown", { open: true, active: -1 }, 0)).toMatchObject({ active: -1 });
  });

  it("takes the marked line with Enter, and never sends the form while open", () => {
    expect(keyInList("Enter", { open: true, active: 1 }, 3)).toMatchObject({ take: 1, open: false, used: true });
    expect(keyInList("Enter", { open: true, active: -1 }, 3)).toMatchObject({ open: true, used: true });
    expect(keyInList("Enter", { open: false, active: -1 }, 3).used).toBe(false);
  });

  it("closes with Escape, then empties, and lets Tab go on", () => {
    expect(keyInList("Escape", { open: true, active: 1 }, 3)).toMatchObject({ open: false, used: true });
    expect(keyInList("Escape", { open: false, active: -1 }, 3)).toMatchObject({ clear: true });
    expect(keyInList("Tab", { open: true, active: 1 }, 3)).toMatchObject({ open: false, used: false });
  });
});

describe("what stops a save", () => {
  const pick = { category: 11, sub: "1", query: null, chosen: true };
  it("is nothing after a choice", () => expect(pickProblem(pick)).toBeNull());
  it("is a search that was not taken from the list", () => expect(pickProblem({ ...pick, query: "dead" })).toMatch(/in the list/));
  it("is no choice at all, or an emptied field", () => {
    expect(pickProblem({ ...pick, chosen: false })).toMatch(/first/);
    expect(pickProblem({ ...pick, query: "" })).toMatch(/first/);
  });
});
