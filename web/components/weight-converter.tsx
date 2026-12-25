"use client";

import { useState } from "react";
import { convertWeightEntry, type WeightUnit } from "@/lib/weight-units";

/** Two fields for the same weight. Nothing here is saved. */
export function WeightConverter() {
  const [entry, setEntry] = useState<{ value: string; unit: WeightUnit }>({ value: "100", unit: "lb" });
  return (
    <div className="grid max-w-[460px] grid-cols-2 gap-5">
      {(["lb", "kg"] as const).map((unit) => (
        <label key={unit}>
          <span className="mb-1.5 block">{unit === "lb" ? "Pounds" : "Kilograms"}</span>
          <input aria-label={unit === "lb" ? "Pounds to convert" : "Kilograms to convert"} type="text" inputMode="decimal" autoComplete="off" value={convertWeightEntry(entry, unit)} onChange={(e) => setEntry({ value: e.target.value, unit })} className="field" />
        </label>
      ))}
    </div>
  );
}
