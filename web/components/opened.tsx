"use client";

import { useState } from "react";

/** A button that gives its place to the form it opens. `first` is the one to press first on the page. */
export function Opened({ label, first, children }: { label: string; first?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  if (open) return <div className="mx-auto max-w-[380px] text-left">{children}</div>;
  return (
    <button type="button" onClick={() => setOpen(true)} className={`${first ? "btn" : "ghost"} w-full md:w-[200px]`}>
      {label}
    </button>
  );
}
