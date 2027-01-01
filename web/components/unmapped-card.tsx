"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Part } from "@/components/look/scene";
import { GarminPicker } from "@/components/garmin-picker";
import { noPick, Numbers, saveName, type CategoryOption } from "@/components/mapping-form";
import { withBasePath } from "@/lib/base-path";
import { pickProblem } from "@/lib/garmin-search";

interface Unmapped {
  name: string;
  count: number;
}

/**
 * The exercises that Garmin shows as "Unknown", because nothing says which of its names they have.
 * /api/unmapped-exercises reads the workouts in Hevy, so this comes after the page. It is not there
 * when every exercise has a name.
 */
export function UnmappedCard({ categories }: { categories: CategoryOption[] }) {
  const router = useRouter();
  const [items, setItems] = useState<Unmapped[]>([]);

  useEffect(() => {
    let here = true;
    fetch(withBasePath("/api/unmapped-exercises"))
      .then((r) => r.json())
      .then((d: { unmapped?: Unmapped[] }) => {
        if (here) setItems(Array.isArray(d.unmapped) ? d.unmapped : []);
      })
      .catch(() => {});
    return () => {
      here = false;
    };
  }, []);

  if (items.length === 0) return null;
  return (
    <Part
      title={items.length === 1 ? "One exercise has no name on Garmin" : `${items.length} exercises have no name on Garmin`}
      under="Garmin shows them as Unknown. Search for the exercise, and the next workout takes it along."
    >
      <ul className="rows max-w-[1000px]">
        {items.map((it) => (
          <Row
            key={it.name}
            item={it}
            categories={categories}
            done={() => {
              setItems((all) => all.filter((x) => x.name !== it.name));
              router.refresh();
            }}
          />
        ))}
      </ul>
    </Part>
  );
}

function Row({ item, categories, done }: { item: Unmapped; categories: CategoryOption[]; done: () => void }) {
  const [pick, setPick] = useState(() => noPick(categories));
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);

  /** A new choice answers what the row last said, so that goes away. */
  function choose(next: typeof pick) {
    setPick(next);
    setWrong(null);
  }

  async function save() {
    const problem = pickProblem(pick);
    if (problem) {
      setWrong(problem);
      return;
    }
    setBusy(true);
    const answer = await saveName(item.name, pick.category, pick.sub);
    setBusy(false);
    setWrong(answer);
    if (!answer) done();
  }

  return (
    <li className="grid items-center gap-x-5 gap-y-3 py-4 md:grid-cols-[minmax(0,1.5fr)_minmax(0,2fr)_auto]">
      <span className="min-w-0">
        <span className="block font-[650] text-hot">{item.name}</span>
        <span className="block text-soft">{item.count === 1 ? "in one workout" : `in ${item.count} workouts`}</span>
      </span>
      <GarminPicker value={pick} onChange={choose} label={`Exercise on Garmin for ${item.name}`} />
      <button type="button" onClick={save} disabled={busy} className="btn">
        {busy ? "Saving" : "Save"}
      </button>
      <Numbers categories={categories} value={pick} onChange={choose} of={item.name} />
      {wrong && (
        <p role="alert" className="font-[650] text-alarm col-span-full">
          {wrong}
        </p>
      )}
    </li>
  );
}
