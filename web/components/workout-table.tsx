"use client";

import { useEffect, useState } from "react";
import { IntentLink } from "@/components/intent-link";
import { withBasePath } from "@/lib/base-path";
import type { DrawnState } from "@/lib/drawn-workouts";

export interface WorkoutLine {
  id: string;
  href: string;
  name: string;
  day: string;
  state: DrawnState;
  word: string;
  best: string | null;
  lifted: string | null;
  calories: string | null;
  heart: number | null;
  /** hevy2garmin sent it, so it can be sent again after a change in Hevy. */
  ours: boolean;
}

const COLUMNS = "md:grid md:grid-cols-[minmax(0,3.2fr)_1.3fr_1.2fr_1.2fr_1fr_0.8fr_1.4fr] md:items-baseline md:gap-x-6";
const wordClass = (state: DrawnState) => (state === "failed" ? "font-[650] text-alarm" : state === "waits" ? "font-[650] text-hot" : "");

/**
 * All workouts, newest first. A row opens the page of its workout, and everything you can do with
 * one is there.
 *
 * Which ones were changed in Hevy after they were sent (#701) loads after the list is there, from
 * /api/edited-workouts, so the page never waits for Hevy. When that fails, no row says it.
 */
export function WorkoutTable({ lines }: { lines: WorkoutLine[] }) {
  const [edited, setEdited] = useState<ReadonlySet<string>>(new Set());
  const ask = lines.some((l) => l.ours);

  useEffect(() => {
    if (!ask) return;
    let here = true;
    fetch(withBasePath("/api/edited-workouts"))
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { editedIds?: unknown } | null) => {
        const ids = Array.isArray(d?.editedIds) ? d.editedIds.filter((id): id is string => typeof id === "string") : [];
        if (here) setEdited(new Set(ids));
      })
      .catch(() => {});
    return () => {
      here = false;
    };
  }, [ask]);

  return (
    <div className="tabular-nums" role="table" aria-label="All workouts">
      <div role="row" className={`${COLUMNS} pb-2 text-soft max-md:hidden`}>
        <span role="columnheader">Workout</span>
        <span role="columnheader">Day</span>
        <span role="columnheader" className="text-right">Heaviest set</span>
        <span role="columnheader" className="text-right">Lifted</span>
        <span role="columnheader" className="text-right">Calories</span>
        <span role="columnheader" className="text-right">Heart</span>
        <span role="columnheader">State</span>
      </div>
      <div className="rows border-t-[1.5px] border-line">
        {lines.map((l) => {
          const changed = l.ours && edited.has(l.id);
          const word = changed ? "changed in Hevy" : l.word;
          return (
            <IntentLink key={l.id} href={l.href} role="row" className={`${COLUMNS} group flex items-center justify-between gap-4 py-3`}>
              <span role="cell" className="min-w-0">
                <span className="block truncate font-[600] group-hover:underline">{l.name}</span>
                <span className={`block text-[15px] md:hidden ${changed ? "font-[650] text-hot" : wordClass(l.state)}`}>
                  {l.day}, {word}
                </span>
              </span>
              <span role="cell" className="max-md:hidden">{l.day}</span>
              <span role="cell" className="shrink-0 text-right font-[650] md:font-[400]">{l.best ?? <span className="text-soft max-md:hidden">none</span>}</span>
              <span role="cell" className="text-right max-md:hidden">{l.lifted ?? <span className="text-soft">none</span>}</span>
              <span role="cell" className="text-right max-md:hidden">{l.calories ?? <span className="text-soft">none</span>}</span>
              <span role="cell" className="text-right max-md:hidden">{l.heart ?? <span className="text-soft">none</span>}</span>
              <span role="cell" className={`max-md:hidden ${changed ? "font-[650] text-hot" : wordClass(l.state)}`} title={changed ? "Changed in Hevy after it was sent. Open it and press Resync to update Garmin." : undefined}>
                {word}
              </span>
            </IntentLink>
          );
        })}
      </div>
    </div>
  );
}
