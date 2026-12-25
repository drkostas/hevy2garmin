"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { withBasePath } from "@/lib/base-path";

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
  const [category, setCategory] = useState(first);
  const [sub, setSub] = useState(firstSub);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const wanted = name.trim();
    if (!wanted) {
      setSaid({ ok: false, text: "Write the name of the exercise exactly as Hevy has it." });
      return;
    }
    setBusy(true);
    const wrong = await saveName(wanted, category, sub);
    setBusy(false);
    if (wrong) {
      setSaid({ ok: false, text: wrong });
      return;
    }
    setSaid({ ok: true, text: `Saved. The next workout with ${wanted} takes this name to Garmin.` });
    setName("");
    setSub("0");
    if (edit) router.replace("/mappings");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="grid max-w-[1000px] items-end gap-x-5 gap-y-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_130px_auto]">
      <label>
        <span className="mb-1.5 block">Exercise in Hevy</span>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Cable Lateral Raise" className="field" />
      </label>
      <label>
        <span className="mb-1.5 block">Group on Garmin</span>
        <CategorySelect categories={categories} value={category} onChange={setCategory} />
      </label>
      <label>
        <span className="mb-1.5 block">Number in it</span>
        <input type="number" min={0} value={sub} onChange={(e) => setSub(e.target.value)} className="field" />
      </label>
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
      {said && (
        <p role={said.ok ? "status" : "alert"} className={`md:col-span-4 ${said.ok ? "" : "font-[650] text-alarm"}`}>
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
