"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { withBasePath } from "@/lib/base-path";
import { keyInList, searchExercises, SHOWN, type GarminExercise, type Pick } from "@/lib/garmin-search";

/**
 * One search field over the names of Garmin's exercises, as a combobox. A choice fills in the group
 * and the number. The list of names is loaded when the field is first used, or at once for a name
 * that already has a pair, so that the field can say which exercise it is.
 */
export function GarminPicker({ value, onChange, label, inputId }: { value: Pick; onChange: (pick: Pick) => void; label?: string; inputId?: string }) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [all, setAll] = useState<readonly GarminExercise[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [used, setUsed] = useState(value.chosen);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  useEffect(() => {
    if (!used || all) return;
    let here = true;
    fetch(withBasePath("/api/garmin-exercises"))
      .then((res) => (res.ok ? (res.json() as Promise<GarminExercise[]>) : Promise.reject(new Error(String(res.status)))))
      .then(
        (list) => here && setAll(list),
        () => {
          if (!here) return;
          setFailed(true);
          setUsed(false);
        },
      );
    return () => {
      here = false;
    };
  }, [used, all]);

  // A press outside closes the list. Leaving the field alone does not, because a phone takes the
  // focus away when its keyboard is put down to read the list.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const found = useMemo(() => (all ? searchExercises(all, value.query ?? "") : []), [all, value.query]);
  const shown = found.slice(0, SHOWN);

  useEffect(() => {
    if (open && active >= 0) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, active, id]);

  const current = value.chosen ? all?.find((e) => e.category === value.category && String(e.subcategory) === value.sub) : undefined;
  const text = value.query ?? (current ? `${current.name}, ${current.group}` : "");

  function load() {
    setFailed(false);
    setUsed(true);
  }

  function take(e: GarminExercise) {
    onChange({ category: e.category, sub: String(e.subcategory), query: null, chosen: true });
    setOpen(false);
    setActive(-1);
  }

  function key(e: React.KeyboardEvent) {
    const answer = keyInList(e.key, { open, active }, shown.length);
    if (answer.used) e.preventDefault();
    setOpen(answer.open);
    setActive(answer.active);
    if (answer.take !== undefined) take(shown[answer.take]);
    if (answer.clear && value.query !== null) onChange({ ...value, query: null });
  }

  function says(): string {
    if (!all) return failed ? "The list did not load. You can still give the group and the number." : "Reading the list";
    if (found.length === 0) return "No exercise has these words in its name.";
    if (found.length > SHOWN) return `${found.length} exercises. Write more of the name to see the others.`;
    return found.length === 1 ? "1 exercise" : `${found.length} exercises`;
  }

  return (
    <div
      ref={box}
      className="relative min-w-0"
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <input
        id={inputId}
        type="text"
        role="combobox"
        aria-label={label ?? "Exercise on Garmin"}
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder="Search, like dead bug"
        value={text}
        onFocus={(e) => {
          load();
          e.target.select();
        }}
        onChange={(e) => {
          load();
          onChange({ ...value, query: e.target.value });
          setOpen(true);
          setActive(e.target.value.trim() ? 0 : -1);
        }}
        onClick={() => setOpen(true)}
        onKeyDown={key}
        className="field"
      />
      <div className="options" hidden={!open}>
        <ul id={`${id}-list`} role="listbox" aria-label="Exercises on Garmin">
          {open &&
            shown.map((e, i) => (
              <li
                key={`${e.category}-${e.subcategory}`}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === active}
                // The field keeps the focus, so the list does not close before the press arrives.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => take(e)}
              >
                <span className="font-[650]">{e.name}</span>, {e.group}
              </li>
            ))}
        </ul>
        <p aria-hidden className="px-3.5 py-2">
          {open ? says() : ""}
        </p>
      </div>
      {/* Outside the box, which is hidden while closed: a screen reader can miss what appears with it. */}
      <p role="status" className="sr-only">
        {open ? says() : ""}
      </p>
    </div>
  );
}
