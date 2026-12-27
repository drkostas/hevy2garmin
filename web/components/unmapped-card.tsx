"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Part } from "@/components/look/scene";
import { CategorySelect, saveName, type CategoryOption } from "@/components/mapping-form";
import { withBasePath } from "@/lib/base-path";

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
      under="Garmin shows them as Unknown. Choose a group, and the next workout takes it along."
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
  const [category, setCategory] = useState(categories[0]?.id ?? 0);
  const [sub, setSub] = useState("0");
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    const answer = await saveName(item.name, category, sub);
    setBusy(false);
    setWrong(answer);
    if (!answer) done();
  }

  return (
    <li className="grid items-center gap-x-5 gap-y-3 py-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_130px_auto]">
      <span className="min-w-0">
        <span className="block font-[650] text-hot">{item.name}</span>
        <span className="block text-soft">{item.count === 1 ? "in one workout" : `in ${item.count} workouts`}</span>
      </span>
      <CategorySelect categories={categories} value={category} onChange={setCategory} aria-label={`Group on Garmin for ${item.name}`} />
      <input type="number" min={0} value={sub} onChange={(e) => setSub(e.target.value)} aria-label={`Number in the group for ${item.name}`} className="field" />
      <button type="button" onClick={save} disabled={busy} className="btn">
        {busy ? "Saving" : "Save"}
      </button>
      {wrong && (
        <p role="alert" className="font-[650] text-alarm md:col-span-4">
          {wrong}
        </p>
      )}
    </li>
  );
}
