/** One thing somebody can do in the settings: what it is, what it does, its buttons, and how it went. */
export function ActionRow({ title, children, buttons, said, wrong, alarm }: { title: string; children: React.ReactNode; buttons: React.ReactNode; said?: React.ReactNode; wrong?: string | null; alarm?: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-10 gap-y-3 py-5">
      <div className="min-w-0 max-w-[66ch] flex-1 basis-72">
        <h3 className={`text-[19px] leading-snug ${alarm ? "text-alarm" : ""}`}>{title}</h3>
        <div className="mt-1 text-soft">{children}</div>
        {said && (
          <p role="status" className="mt-2">
            {said}
          </p>
        )}
        {wrong && (
          <p role="alert" className="mt-2 font-[650] text-alarm">
            {wrong}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">{buttons}</div>
    </div>
  );
}
