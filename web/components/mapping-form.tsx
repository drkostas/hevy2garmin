"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { GarminPicker } from "@/components/garmin-picker";
import { withBasePath } from "@/lib/base-path";
import { pickProblem, type Pick } from "@/lib/garmin-search";

export interface CategoryOption {
  id: number;
  name: string;
}

/** Saves a name, and answers with what went wrong, or null. */
export async function saveName(hevyName: string, category: number, subcategory: string): Promise<string | null> {
  try {
    const res = await fetch(withBasePath("/api/mapping"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hevy_name: hevyName, category, subcategory: Number.parseInt(subcategory || "0", 10) }),
    });
    const d = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    return res.ok && d.ok ? null : (d.error ?? `Request failed (${res.status}).`);
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

export function CategorySelect({ categories, value, onChange, ...rest }: { categories: CategoryOption[]; value: number; onChange: (id: number) => void; id?: string; "aria-label"?: string }) {
  return (
    <select {...rest} value={value} onChange={(e) => onChange(Number.parseInt(e.target.value, 10))} className="field">
      {categories.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  );
}

/**
 * The group and the number of the chosen exercise. The search fills them in, and they can be given
 * by hand too, which is the only way to a pair that Garmin's list does not have.
 */
export function Numbers({ categories, value, onChange, of }: { categories: CategoryOption[]; value: Pick; onChange: (pick: Pick) => void; of?: string }) {
  const byHand = (change: Partial<Pick>) => onChange({ ...value, ...change, query: null, chosen: true });
  const group = categories.find((c) => c.id === value.category)?.name ?? `Category ${value.category}`;
  return (
    <details className="col-span-full">
      <summary className="link min-h-[40px] cursor-pointer py-2">{value.chosen ? `Group and number: ${group}, ${value.sub || "0"}` : "Or give the group and the number yourself"}</summary>
      <div className="mt-2 grid items-end gap-x-5 gap-y-3 sm:grid-cols-[minmax(0,320px)_130px]">
        <label>
          <span className="mb-1.5 block">Group on Garmin</span>
          <CategorySelect categories={categories} value={value.category} onChange={(category) => byHand({ category })} aria-label={of && `Group on Garmin for ${of}`} />
        </label>
        <label>
          <span className="mb-1.5 block">Number in it</span>
          <input type="number" min={0} value={value.sub} onChange={(e) => byHand({ sub: e.target.value })} aria-label={of && `Number in the group for ${of}`} className="field" />
        </label>
      </div>
    </details>
  );
}

/** Nothing chosen yet. The number fields start where they always did. */
export const noPick = (categories: CategoryOption[]): Pick => ({ category: categories[0]?.id ?? 0, sub: "0", query: null, chosen: false });

/**
 * Gives an exercise another name on Garmin. The table under it opens this form for one exercise with
 * ?edit=name&cat=c&sub=s. useSearchParams needs the Suspense.
 */
export function MappingForm({ categories }: { categories: CategoryOption[] }) {
  return (
    <Suspense fallback={<Fields categories={categories} edit={null} category={categories[0]?.id ?? 0} sub="0" />}>
      <FromAddress categories={categories} />
    </Suspense>
  );
}

function FromAddress({ categories }: { categories: CategoryOption[] }) {
  const params = useSearchParams();
  const edit = params.get("edit");
  const cat = Number.parseInt(params.get("cat") ?? "", 10);
  const sub = params.get("sub");
  // The key makes new fields when the table opens another exercise, so nothing is copied in an effect.
  return <Fields key={edit ?? ""} categories={categories} edit={edit} category={edit && Number.isFinite(cat) ? cat : (categories[0]?.id ?? 0)} sub={edit && sub !== null ? sub : "0"} />;
}

function Fields({ categories, edit, category: first, sub: firstSub }: { categories: CategoryOption[]; edit: string | null; category: number; sub: string }) {
  const router = useRouter();
  const [name, setName] = useState(edit ?? "");
  const [pick, setPick] = useState<Pick>({ category: first, sub: firstSub, query: null, chosen: edit !== null });
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);

  /** A new choice answers what the form last said, so that goes away. */
  function choose(next: Pick) {
    setPick(next);
    setSaid(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const wanted = name.trim();
    if (!wanted) {
      setSaid({ ok: false, text: "Write the name of the exercise exactly as Hevy has it." });
      return;
    }
    const problem = pickProblem(pick);
    if (problem) {
      setSaid({ ok: false, text: problem });
      return;
    }
    setBusy(true);
    const wrong = await saveName(wanted, pick.category, pick.sub);
    setBusy(false);
    if (wrong) {
      setSaid({ ok: false, text: wrong });
      return;
    }
    setSaid({ ok: true, text: `Saved. The next workout with ${wanted} takes this name to Garmin.` });
    setName("");
    setPick(noPick(categories));
    if (edit) router.replace("/mappings");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="grid max-w-[1000px] items-end gap-x-5 gap-y-4 md:grid-cols-[minmax(0,1.5fr)_minmax(0,2fr)_auto]">
      <label>
        <span className="mb-1.5 block">Exercise in Hevy</span>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Cable Lateral Raise" className="field" />
      </label>
      <div className="min-w-0">
        <label htmlFor="garmin-exercise" className="mb-1.5 block">
          Exercise on Garmin
        </label>
        <GarminPicker inputId="garmin-exercise" value={pick} onChange={choose} />
      </div>
      <span className="flex gap-3">
        <button type="submit" disabled={busy} className="btn">
          {busy ? "Saving" : "Save"}
        </button>
        {edit && (
          <button type="button" onClick={() => router.replace("/mappings")} className="ghost">
            Clear
          </button>
        )}
      </span>
      <Numbers categories={categories} value={pick} onChange={choose} />
      {said && (
        <p role={said.ok ? "status" : "alert"} className={`col-span-full ${said.ok ? "" : "font-[650] text-alarm"}`}>
          {said.text}
        </p>
      )}
    </form>
  );
}

/** Takes a name of the user away, after one more press. */
export function DeleteMappingButton({ hevyName }: { hevyName: string }) {
  const router = useRouter();
  const [step, setStep] = useState<"still" | "ask" | "busy" | "failed">("still");

  async function remove() {
    setStep("busy");
    const ok = await fetch(withBasePath("/api/mapping/delete"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hevy_name: hevyName }),
    }).then(
      (r) => r.ok,
      () => false,
    );
    setStep(ok ? "still" : "failed");
    if (ok) router.refresh();
  }

  if (step === "ask" || step === "busy") {
    return (
      <span className="flex shrink-0 gap-2">
        <button type="button" onClick={remove} disabled={step === "busy"} className="btn small alarm">
          {step === "busy" ? "Removing" : "Remove it"}
        </button>
        <button type="button" onClick={() => setStep("still")} disabled={step === "busy"} className="ghost small">
          Keep it
        </button>
      </span>
    );
  }
  return (
    <span className="flex shrink-0 items-center gap-3">
      {step === "failed" && <span className="font-[650] text-alarm">It is still there</span>}
      <button type="button" onClick={() => setStep("ask")} aria-label={`Remove the name of ${hevyName}`} className="ghost small">
        Remove
      </button>
    </span>
  );
}
