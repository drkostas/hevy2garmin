/** The frame of every page: the sky with its title and picture, and the floor under it. */
export function Scene({
  title,
  under,
  action,
  picture,
  children,
}: {
  title: React.ReactNode;
  under?: React.ReactNode;
  /** The button to press first. It stands beside the title. */
  action?: React.ReactNode;
  picture?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <main className="flex flex-1 flex-col">
      <section className="sky">
        <header className="edge head">
          <div className="min-w-0 max-w-[900px]">
            <h1 className="title">{title}</h1>
            {under && <div className="under">{under}</div>}
          </div>
          {action}
        </header>
        {picture}
      </section>
      <div className="floor">{children}</div>
    </main>
  );
}

/** A part of the floor with its own heading. */
export function Part({ title, under, id, action, children }: { title: string; under?: React.ReactNode; id?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="edge pt-14" id={id} aria-label={title}>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="part">{title}</h2>
          {under && <p className="mt-1.5 max-w-[66ch] text-soft">{under}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** One of the columns under the cable car. On a wide screen an app stands under its own mountain. */
export function Side({ title, under, className = "", children }: { title: string; under: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className={`md:text-center ${className}`}>
      <h2 className="text-[22px] leading-tight tracking-[-0.02em] md:text-[30px]">{title}</h2>
      <p className="mb-4 mt-1 md:mb-6 md:mt-2">{under}</p>
      {children}
    </section>
  );
}

/** A few numbers in one line, with their names under them. */
export function Facts({ facts }: { facts: ReadonlyArray<{ name: string; value: React.ReactNode }> }) {
  return (
    <>
      <dl className="flex flex-wrap gap-x-14 gap-y-6 max-md:hidden">
        {facts.map((f) => (
          <div key={f.name} className="flex flex-col-reverse">
            <dt className="mt-1 text-[17px]">{f.name}</dt>
            <dd className="big text-[28px]">{f.value}</dd>
          </div>
        ))}
      </dl>
      <dl className="md:hidden">
        {facts.map((f) => (
          <div key={f.name} className="flex items-baseline justify-between gap-4 py-1.5">
            <dt>{f.name}</dt>
            <dd className="font-[650] tabular-nums [&_.unit]:text-[0.85em]">{f.value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

/** Words in the place of something that is not there. */
export function Nothing({ children }: { children: React.ReactNode }) {
  return <p className="max-w-[66ch] py-2 text-soft">{children}</p>;
}

/** Shown when no address of a database is configured, so an empty page is not taken for lost data. */
export function NoDatabase({ children }: { children?: React.ReactNode }) {
  return (
    <p className="edge max-w-[80ch] pt-8 text-hot" role="status">
      No database is configured (DATABASE_URL is unset), so nothing can be shown. {children}
    </p>
  );
}
