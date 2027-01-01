"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { categoryName } from "@/lib/garmin-categories";

interface Named {
  name: string;
  category: number;
  subcategory: number;
  /** What Garmin calls the pair. The page works it out, so the browser needs no list for the table. */
  garmin: string;
}

const FIRST = 24;

/**
 * Every exercise with its name on Garmin: the ones that come with hevy2garmin, and the user's own,
 * which count more. A press on "Change" fills the form above.
 */
export function MappingsTable({ builtin, custom }: { builtin: Named[]; custom: Named[] }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);

  const entries = useMemo(() => {
    const byName = new Map<string, Named & { own: boolean }>();
    for (const b of builtin) byName.set(b.name, { ...b, own: false });
    for (const c of custom) byName.set(c.name, { ...c, own: true });
    return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [builtin, custom]);

  const q = query.trim().toLowerCase();
  const found = q ? entries.filter((e) => e.name.toLowerCase().includes(q) || categoryName(e.category).toLowerCase().includes(q) || e.garmin.toLowerCase().includes(q)) : entries;
  const shown = all || q ? found : found.slice(0, FIRST);

  function change(e: Named) {
    router.replace(`/mappings?edit=${encodeURIComponent(e.name)}&cat=${e.category}&sub=${e.subcategory}`, { scroll: false });
    document.getElementById("mapping-form")?.scrollIntoView({ block: "center" });
  }

  return (
    <div className="max-w-[1000px]">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search an exercise" aria-label="Search an exercise" className="field max-w-[420px]" />
        <span className="tabular-nums text-soft" role="status">
          {q ? `${found.length} of ${entries.length}` : `${entries.length} exercises`}
        </span>
      </div>
      <ul className="rows">
        {shown.map((e) => (
          <li key={e.name} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 py-2 md:grid-cols-[minmax(0,2fr)_minmax(0,1.6fr)_auto]">
            <span className="min-w-0 font-[600]">{e.name}</span>
            <span className="text-soft max-md:col-start-1">
              {e.garmin}
              {e.own && <span className="font-[650] text-hot">, chosen by you</span>}
            </span>
            <button type="button" onClick={() => change(e)} aria-label={`Change the name of ${e.name}`} className="link min-h-[40px] max-md:col-start-2 max-md:row-span-2 max-md:row-start-1">
              Change
            </button>
          </li>
        ))}
        {found.length === 0 && <li className="py-3 text-soft">No exercise has these letters in its name or its name on Garmin.</li>}
      </ul>
      {shown.length < found.length && (
        <button type="button" onClick={() => setAll(true)} className="ghost mt-5">
          Show all {found.length}
        </button>
      )}
    </div>
  );
}
