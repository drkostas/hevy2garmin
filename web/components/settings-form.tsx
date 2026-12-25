"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { withBasePath } from "@/lib/base-path";
import type { AutoSyncWords } from "@/lib/look/auto-sync-words";
import { convertWeightEntry, weightFromKg, weightToKg, type WeightUnit } from "@/lib/weight-units";

interface Props {
  /** A GitHub token is saved (platform_credentials 'github'); the value itself is never sent to the browser. */
  githubTokenSet?: boolean;
  /** A self-hosted server's own sync schedule (lib/server-schedule.ts). It takes the place of the switch. */
  serverSchedule?: string | null;
  /** Something calls /api/scheduled-sync here, which is Vercel's timer. Without it the switch would do nothing. */
  hasTimer: boolean;
  /** What the automatic sync did last (lib/look/auto-sync-words.ts). */
  autoSyncSays: AutoSyncWords;
  autoSyncEnabled: boolean;
  autoSyncInterval: number;
  hrFusionEnabled: boolean;
  /** Put the workout's Hevy photos on its Garmin activity (#237). */
  photosEnabled: boolean;
  mergeWatchStrategy: string;
  weightKg: number | null;
  weightUnit?: WeightUnit;
  birthYear: number | null;
  sex: string | null;
  vo2max: number | null;
  timezone: string | null;
  mergeMode: boolean;
  descriptionEnabled: boolean;
  mergeOverlapPct: number | null;
  mergeMaxDriftMin: number | null;
  mergeActivityTypes: string[];
  workingSetSeconds: number | null;
  warmupSetSeconds: number | null;
  restBetweenSetsSeconds: number | null;
  restBetweenExercisesSeconds: number | null;
  /** Workouts that finished before this are never sync candidates (#647). */
  syncStartDate: string | null;
}

const INTERVALS = [30, 60, 120, 240, 360, 720, 1440];
const STRATEGIES: { value: string; label: string }[] = [
  { value: "merge", label: "Add the sets to it" },
  { value: "replace", label: "Replace it" },
  { value: "describe", label: "Write only its notes" },
];
const ZONES = ["UTC", "Europe/London", "Europe/Paris", "America/New_York", "America/Los_Angeles", "Asia/Tokyo", "Australia/Sydney"];

function every(m: number): string {
  if (m < 60) return `Every ${m} minutes`;
  if (m === 60) return "Every hour";
  return m < 1440 ? `Every ${m / 60} hours` : "Every day";
}

const text = (n: number | null, other = ""): string => (n === null ? other : String(n));

function number(s: string): number | undefined {
  const n = Number(s.trim());
  return s.trim() && Number.isFinite(n) ? n : undefined;
}

/** One line of the settings: what it is, and the field with its value. */
function Row({ label, hint, more, children }: { label: string; hint?: string; more?: React.ReactNode; children: (id: string, hintId: string | undefined) => React.ReactNode }) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="border-b-[1.5px] border-line py-1.5">
      <div className="flex min-h-[40px] items-center justify-between gap-4">
        <label htmlFor={id} className="shrink-0">{label}</label>
        {children(id, hintId)}
      </div>
      {hint && (
        <p id={hintId} className="pb-1.5 text-[15px] leading-snug text-soft">
          {hint}
        </p>
      )}
      {more}
    </div>
  );
}

function Switch({ label, hint, more, on, set }: { label: string; hint?: string; more?: React.ReactNode; on: boolean; set: (v: boolean) => void }) {
  return (
    <Row label={label} hint={hint} more={more}>
      {(id, hintId) => <input type="checkbox" role="switch" id={id} aria-describedby={hintId} checked={on} onChange={(e) => set(e.target.checked)} className="switch" />}
    </Row>
  );
}

function Pick({ label, hint, value, set, options, disabled }: { label: string; hint?: string; value: string; set: (v: string) => void; options: ReadonlyArray<{ value: string; label: string }>; disabled?: boolean }) {
  return (
    <Row label={label} hint={hint}>
      {(id, hintId) => (
        <select id={id} aria-describedby={hintId} value={value} disabled={disabled} onChange={(e) => set(e.target.value)} className="cell">
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </Row>
  );
}

function Count({ label, hint, unit, value, set, min, max, step = 1, placeholder }: { label: string; hint?: string; unit?: string; value: string; set: (v: string) => void; min: number; max: number; step?: number | "any"; placeholder?: string }) {
  return (
    <Row label={label} hint={hint}>
      {(id, hintId) => (
        <span className="flex min-w-0 items-center gap-1.5 font-[650]">
          <input id={id} aria-describedby={hintId} type="number" min={min} max={max} step={step} value={value} placeholder={placeholder} onChange={(e) => set(e.target.value)} className="cell w-24" />
          {unit}
        </span>
      )}
    </Row>
  );
}

/**
 * Everything somebody can set, except the two connections, which stand on the setup page. It is
 * saved with one press: /api/settings writes the keys that both programs read (config.py).
 */
export function SettingsForm(p: Props) {
  const router = useRouter();
  const [autoSync, setAutoSync] = useState(p.autoSyncEnabled);
  const [githubPat, setGithubPat] = useState("");
  const [interval, setIntervalMin] = useState(p.autoSyncInterval);
  const [hrFusion, setHrFusion] = useState(p.hrFusionEnabled);
  const [photos, setPhotos] = useState(p.photosEnabled);
  const [strategy, setStrategy] = useState(p.mergeWatchStrategy);
  const [unit, setUnit] = useState<WeightUnit>(p.weightUnit ?? "kg");
  const [weightEntry, setWeightEntry] = useState<{ value: string; unit: WeightUnit }>({ value: text(p.weightKg), unit: "kg" });
  const [birthYear, setBirthYear] = useState(text(p.birthYear));
  const [sex, setSex] = useState(p.sex ?? "male");
  const [vo2max, setVo2max] = useState(text(p.vo2max));
  const [timezone, setTimezone] = useState(p.timezone ?? "");
  const [syncStartDate, setSyncStartDate] = useState(p.syncStartDate ?? "");
  const [mergeMode, setMergeMode] = useState(p.mergeMode);
  const [descEnabled, setDescEnabled] = useState(p.descriptionEnabled);
  const [overlap, setOverlap] = useState(text(p.mergeOverlapPct, "70"));
  const [drift, setDrift] = useState(text(p.mergeMaxDriftMin, "20"));
  const [extraTypes, setExtraTypes] = useState(p.mergeActivityTypes.filter((t) => t && t !== "strength_training").join(", "));
  const [workingSet, setWorkingSet] = useState(text(p.workingSetSeconds, "40"));
  const [warmupSet, setWarmupSet] = useState(text(p.warmupSetSeconds, "25"));
  const [restSets, setRestSets] = useState(text(p.restBetweenSetsSeconds, "75"));
  const [restEx, setRestEx] = useState(text(p.restBetweenExercisesSeconds, "120"));

  const [pulling, setPulling] = useState(false);
  const [pulled, setPulled] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAs, setSavedAs] = useState<string | null>(null);

  const extras = extraTypes.split(",").map((t) => t.trim()).filter(Boolean);
  const profile: Record<string, unknown> = { sex };
  const weight = number(weightEntry.value);
  if (weight !== undefined) profile.weight_kg = weightToKg(weight, weightEntry.unit);
  if (number(birthYear) !== undefined) profile.birth_year = number(birthYear);
  if (number(vo2max) !== undefined) profile.vo2max = number(vo2max);
  if (timezone.trim()) profile.timezone = timezone.trim();
  const body = {
    display_units: { weight: unit },
    auto_sync: { enabled: autoSync, interval_minutes: interval },
    hr_fusion: { enabled: hrFusion },
    workout_photos: { enabled: photos },
    merge_settings: {
      merge_watch_strategy: strategy,
      merge_mode: mergeMode,
      description_enabled: descEnabled,
      merge_overlap_pct: number(overlap) ?? 70,
      merge_max_drift_min: number(drift) ?? 20,
      merge_activity_types: ["strength_training", ...extras],
    },
    user_profile: profile,
    // Sent even when blank: clearing it is how the older workouts come back
    // as candidates, so an empty string has to reach the server.
    sync_window: { start_date: syncStartDate.trim() },
    timing: {
      working_set_seconds: number(workingSet) ?? 40,
      warmup_set_seconds: number(warmupSet) ?? 25,
      rest_between_sets_seconds: number(restSets) ?? 75,
      rest_between_exercises_seconds: number(restEx) ?? 120,
    },
    ...(githubPat.trim() ? { github_pat: githubPat.trim() } : {}),
  };
  // What the page came with, to know whether there is something to save. The token is only a flag here.
  const now = JSON.stringify({ ...body, github_pat: Boolean(githubPat.trim()) });
  const [first] = useState(now);
  const changed = now !== (savedAs ?? first);

  async function pullFromGarmin() {
    setPulling(true);
    setPulled(null);
    try {
      const res = await fetch(withBasePath("/api/pull-garmin-profile"), { method: "POST" });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; profile?: { weight_kg?: number | null; birth_year?: number | null; sex?: string | null; vo2max?: number | null } };
      if (!res.ok || !j.ok || !j.profile) {
        setPulled(j.error ?? `Request failed (${res.status}).`);
        return;
      }
      if (j.profile.weight_kg != null) setWeightEntry({ value: String(j.profile.weight_kg), unit: "kg" });
      if (j.profile.birth_year != null) setBirthYear(String(j.profile.birth_year));
      if (j.profile.sex) setSex(j.profile.sex);
      if (j.profile.vo2max != null) setVo2max(String(j.profile.vo2max));
      setPulled("The values of Garmin stand here now. Save to keep them.");
    } catch (err) {
      setPulled(err instanceof Error ? err.message : String(err));
    } finally {
      setPulling(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(withBasePath("/api/settings"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error ?? `Request failed (${res.status}).`);
        return;
      }
      setSavedAs(JSON.stringify({ ...body, github_pat: false }));
      setGithubPat("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="edge pt-10">
      <div className="grid gap-x-14 gap-y-10 lg:grid-cols-3">
        <section aria-label="Sync">
          <h2 className="part mb-2">Sync</h2>
          {p.serverSchedule ? (
            <Row label="Sync by itself" hint={`This server syncs ${p.serverSchedule}, and each workout shortly after you finish it. The person who runs the server sets that.`}>
              {(id) => <output id={id} className="font-[650] text-hot">On</output>}
            </Row>
          ) : !p.hasTimer ? (
            <Row label="Sync by itself" hint="This server has no timer of its own. Let its scheduler call /api/cron/sync, and name the times in H2G_SERVER_SYNC_SCHEDULE. The README shows how.">
              {(id) => <output id={id} className="font-[650]">Off</output>}
            </Row>
          ) : (
            <>
              <Switch
                label="Sync by itself"
                hint={autoSync === p.autoSyncEnabled ? p.autoSyncSays.text : "Save to keep this."}
                more={
                  p.autoSyncSays.link && (
                    <p className="pb-2">
                      <a className="link" href={p.autoSyncSays.link.href} target="_blank" rel="noreferrer">
                        {p.autoSyncSays.link.label}
                      </a>
                    </p>
                  )
                }
                on={autoSync}
                set={setAutoSync}
              />
              <Pick label="How often" value={String(interval)} set={(v) => setIntervalMin(Number.parseInt(v, 10))} disabled={!autoSync} options={[...new Set([...INTERVALS, interval])].sort((a, b) => a - b).map((m) => ({ value: String(m), label: every(m) }))} />
            </>
          )}
          <Switch label="Send photos" hint="The photos of a workout go to its activity on Garmin. Videos are not synced." on={photos} set={setPhotos} />
          <Row label="Workouts from" hint="Older workouts are never offered. Leave it empty for your whole history in Hevy.">
            {(id, hintId) => <input id={id} aria-describedby={hintId} type="date" value={syncStartDate} onChange={(e) => setSyncStartDate(e.target.value)} className="cell" />}
          </Row>
          {!p.serverSchedule && (
            <Row label="GitHub token" hint="Only for Update now, which brings a new version into your copy on GitHub. It needs the rights repo and workflow, and it stays in your own database.">
              {(id, hintId) => (
                <input id={id} aria-describedby={hintId} type="password" autoComplete="off" value={githubPat} onChange={(e) => setGithubPat(e.target.value)} placeholder={p.githubTokenSet ? "saved" : "none"} className="cell w-full" />
              )}
            </Row>
          )}
        </section>

        <section aria-label="You">
          <h2 className="part mb-2">You</h2>
          <Pick
            label="Units"
            hint="For your body weight, these pages and the notes on Garmin. Save to apply to future syncs and resyncs."
            value={unit}
            set={(v) => setUnit(v as WeightUnit)}
            options={[
              { value: "kg", label: "Kilograms (kg)" },
              { value: "lb", label: "Pounds (lbs)" },
            ]}
          />
          <Count label="Body weight" unit={unit === "lb" ? "lbs" : "kg"} min={weightFromKg(1, unit)} max={weightFromKg(499, unit)} step="any" value={convertWeightEntry(weightEntry, unit)} set={(value) => setWeightEntry({ value, unit })} placeholder={unit === "lb" ? "180" : "80"} />
          <Count label="Birth year" min={1900} max={2030} value={birthYear} set={setBirthYear} placeholder="1990" />
          <Pick
            label="Sex"
            value={sex}
            set={setSex}
            options={[
              { value: "male", label: "Male" },
              { value: "female", label: "Female" },
            ]}
          />
          <Count label="VO₂max" min={1} max={99} step={0.1} value={vo2max} set={setVo2max} placeholder="45" />
          <Row label="Timezone" hint="So every workout has the right hour.">
            {(id, hintId) => (
              <>
                <input id={id} aria-describedby={hintId} type="text" value={timezone} onChange={(e) => setTimezone(e.target.value)} placeholder="Europe/Paris" list={`${id}-zones`} className="cell w-full" />
                <datalist id={`${id}-zones`}>
                  {ZONES.map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
              </>
            )}
          </Row>
          <button type="button" onClick={pullFromGarmin} disabled={pulling} className="ghost small mt-4">
            {pulling ? "Reading" : "Read these from Garmin"}
          </button>
          {pulled && (
            <p role="status" className="mt-2">
              {pulled}
            </p>
          )}
        </section>

        <section aria-label="Watch">
          <h2 className="part mb-2">Watch</h2>
          <Switch label="Heart rate from the watch" hint="It comes from the activity your watch recorded at the same time." on={hrFusion} set={setHrFusion} />
          <Switch label="Merge with the watch" hint="One activity on Garmin instead of two, when the watch recorded the workout too." on={mergeMode} set={setMergeMode} />
          <Pick label="The watch's activity" value={strategy} set={setStrategy} options={STRATEGIES.some((s) => s.value === strategy) ? STRATEGIES : [...STRATEGIES, { value: strategy, label: strategy }]} />
          <Switch label="Write sets in the notes" on={descEnabled} set={setDescEnabled} />
          <Count label="Rest between sets" unit="s" min={0} max={3600} value={restSets} set={setRestSets} />
        </section>
      </div>

      <details className="mt-10">
        <summary className="link w-fit cursor-pointer font-[650]">More about time and matching</summary>
        <div className="grid gap-x-14 pt-4 lg:grid-cols-3">
          <div>
            <Count label="Rest between exercises" unit="s" min={0} max={3600} value={restEx} set={setRestEx} />
            <Count label="A working set" unit="s" min={1} max={3600} value={workingSet} set={setWorkingSet} />
            <Count label="A warm-up set" unit="s" min={1} max={3600} value={warmupSet} set={setWarmupSet} />
          </div>
          <div>
            <Count label="Shared time" unit="%" hint="So much of both must lie at the same time before they count as one workout." min={50} max={95} value={overlap} set={setOverlap} />
            <Count label="Different start" unit="min" hint="Two activities that begin further apart are never one workout." min={5} max={60} value={drift} set={setDrift} />
          </div>
          <Row label="Other activities" hint="Kinds of activities on Garmin that may be a workout too, with commas between them.">
            {(id, hintId) => <input id={id} aria-describedby={hintId} type="text" value={extraTypes} onChange={(e) => setExtraTypes(e.target.value)} placeholder="indoor_cardio, yoga" className="cell w-full" />}
          </Row>
        </div>
      </details>
      <details className="mt-4">
        <summary className="link w-fit cursor-pointer font-[650]">How are the calories calculated?</summary>
        <div className="max-w-[80ch] pt-3">
          <p>The equation of Keytel (2005) takes your heart rate, weight and age for every minute.</p>
          <p className="mt-2 tabular-nums text-soft">Male (−55.0969 + 0.6309 × heart rate + 0.1988 × weight + 0.2017 × age) / 4.184</p>
          <p className="tabular-nums text-soft">Female (−20.4022 + 0.4472 × heart rate − 0.1263 × weight + 0.074 × age) / 4.184</p>
        </div>
      </details>

      <div className={`flex items-center gap-5 bg-floor py-5 ${changed || error ? "sticky bottom-0 z-20" : ""}`}>
        <button type="submit" disabled={busy || !changed} className="btn">
          {busy ? "Saving" : "Save settings"}
        </button>
        {error ? (
          <span role="alert" className="font-[650] text-alarm">
            {error}
          </span>
        ) : (
          !changed && savedAs !== null && <span role="status">Saved.</span>
        )}
      </div>
    </form>
  );
}
