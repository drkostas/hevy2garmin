/**
 * The pictures of the pages (#917): a chain of mountains, towers of plates, one workout, and the
 * cable car. They hold no state and render on the server. lib/look/drawings.ts says which shapes a
 * picture has, and the phone app draws the same ones.
 */
import { IntentLink } from "@/components/intent-link";
import type { DrawnState } from "@/lib/drawn-workouts";
import { cableDrawing, chainDrawing, cloudDrawing, oneDrawing, peaksDrawing, range, split, towerOf, type Column, type Drawing, type ExercisePeak, type Paint, type Weather } from "@/lib/look/drawings";
import { hill, mountains, outlinePath, scaleOf, share, type DrawnSet, type Scale } from "@/lib/look/mountains";

const css = (paint: Paint | "none"): string => (paint === "none" ? "none" : `var(--${paint})`);

function Picture({ of, className }: { of: Drawing; className: string }) {
  return (
    <svg viewBox={`0 0 ${of.box[0]} ${of.box[1]}`} preserveAspectRatio={of.round ? "xMidYMax meet" : "none"} className={`overflow-visible ${className}`} aria-hidden="true">
      {of.shapes.map((s, i) => (
        <path
          key={i}
          d={s.d}
          fill={css(s.fill)}
          {...(s.stroke && { stroke: css(s.stroke), strokeWidth: s.width, strokeLinejoin: "round", vectorEffect: "non-scaling-stroke" })}
          {...(s.dots && { strokeDasharray: s.dots, strokeLinecap: "round" })}
        />
      ))}
    </svg>
  );
}

function Today({ at, places }: { at: number; places: number }) {
  // At the right edge the flag turns round, so it stays on the page.
  const flip = at / places > 0.88;
  return (
    <div className="pointer-events-none absolute inset-y-0" style={{ left: `${(at / places) * 100}%` }} aria-hidden="true">
      <div className="absolute inset-y-0 w-0.5 bg-ink md:w-[3px]" />
      <div className={`absolute top-0 bg-ink px-2.5 py-0.5 text-[15px] font-[650] text-sky md:px-4 md:py-1 md:text-[18px] ${flip ? "right-0" : "left-0"}`}>Today</div>
    </div>
  );
}

function ChainDrawing({ columns, wide, className }: { columns: readonly Column[]; wide: boolean; className: string }) {
  const drawing = chainDrawing(columns, wide);
  return (
    <div className={`relative ${className}`}>
      <Picture of={drawing} className="absolute inset-0 size-full" />
      <Today at={drawing.past} places={drawing.places} />
    </div>
  );
}

function Name({ c, children, className }: { c: Column; children: React.ReactNode; className: string }) {
  if (!c.href) return <div className={className}>{children}</div>;
  return (
    <IntentLink href={c.href} className={`${className} group`} title={c.fullName}>
      {children}
    </IntentLink>
  );
}

const wordClass = (state: DrawnState): string =>
  state === "failed" ? "font-[650] text-alarm" : state === "waits" ? "font-[650] text-hot" : "";

/** The chain of mountains of the start page. `columns` go from the oldest to the ones ahead. */
export function Chain({ columns, label }: { columns: readonly Column[]; label: string }) {
  return (
    <div role="img" aria-label={label} className="overflow-x-clip">
      <ChainDrawing columns={columns} wide={false} className="h-[clamp(170px,26svh,230px)] lg:hidden" />
      <div className="mx-9 max-lg:hidden">
        <ChainDrawing columns={columns} wide className="h-[clamp(260px,43svh,480px)]" />
      </div>
    </div>
  );
}

/** What the chain draws, in words. It stands under the mountains on a wide screen and as a list on a narrow one. */
export function ChainWords({ columns, newest }: { columns: readonly Column[]; newest: string | null }) {
  const wide = split(columns, 8);
  const narrow = split(columns, 6);
  const ahead = narrow.shown.filter((c) => c.state === "next").slice(0, 2).reverse();
  const done = narrow.shown.filter((c) => c.state !== "next").reverse();
  return (
    <>
      <div className="mx-9 grid grid-rows-[auto_auto_auto_auto] pt-7 max-lg:hidden" style={{ gridTemplateColumns: `repeat(${wide.places}, minmax(0, 1fr))` }}>
        {wide.shown.map((c) => (
          <Name key={c.id} c={c} className="row-span-4 grid min-w-0 grid-rows-subgrid pl-7 pr-1">
            <span className={`line-clamp-2 self-end text-[clamp(18px,1.55vw,22px)] leading-tight group-hover:underline ${c.id === newest ? "font-[750]" : "font-[600]"}`}>{c.name}</span>
            <span className="mt-1 text-[17px]">{c.day}</span>
            <span className={`big mt-5 text-[clamp(28px,2.8vw,40px)] ${c.id === newest ? "text-hot" : ""}`}>
              {c.value ? <Value text={c.value} /> : <span aria-hidden="true">&nbsp;</span>}
            </span>
            <span className={`mt-2.5 text-[17px] ${wordClass(c.state)}`}>{c.word}</span>
          </Name>
        ))}
      </div>
      <div className="edge pt-3 lg:hidden">
        {[ahead, done].map((group, g) => (
          <div key={g} className={g === 1 && ahead.length > 0 ? "mt-1.5 border-t-2 border-hot pt-1.5" : ""}>
            {group.map((c) => (
              <Name key={c.id} c={c} className="flex items-center justify-between gap-4 py-[7px]">
                <span className="min-w-0">
                  <span className={`block truncate text-[18px] leading-snug ${c.id === newest ? "font-[750]" : "font-[600]"}`}>{c.name}</span>
                  <span className={`block text-[15px] leading-snug ${wordClass(c.state)}`}>
                    {c.day}, {c.word}
                  </span>
                </span>
                {c.value && (
                  <span className={`big shrink-0 text-[24px] ${c.id === newest ? "text-hot" : ""}`}>
                    <Value text={c.value} />
                  </span>
                )}
              </Name>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}

/** "82.5 kg" with a small unit. */
export function Value({ text }: { text: string }) {
  const [, n, unit] = /^([\d.,]+)\s*(.*)$/.exec(text) ?? [null, text, ""];
  return (
    <>
      {n}
      {unit && <span className="unit ml-1 text-[0.5em] font-[450] tracking-normal">{unit}</span>}
    </>
  );
}

function TowersDrawing({ columns, most, plate, className }: { columns: readonly Column[]; most: number; plate: number; className: string }) {
  const { shown, past, places } = split(columns, most);
  const newest = shown.filter((c) => c.state !== "next").at(-1)?.id;
  return (
    <div className={`relative grid ${className}`}>
      <div className="grid items-end" style={{ gridTemplateColumns: `repeat(${places}, minmax(0, 1fr))` }}>
        {shown.map((c, i) => {
          const { paint, known, plates } = towerOf(c, i, plate, newest);
          const bare = c.liftedText?.replace(/[^\d.,]/g, "") ?? "\u2013";
          const text = (
            <span className="mb-1.5 block text-center text-[15px] font-[650] tabular-nums lg:mb-3 lg:text-[clamp(16px,1.4vw,20px)]">
              <span className="max-lg:hidden">{c.liftedText ?? "\u2013"}</span>
              {/* On a phone "10,839" is wider than a tower and would touch the line of today. */}
              <span className={`lg:hidden ${bare.length > 5 ? "text-[13px]" : ""}`}>{bare}</span>
            </span>
          );
          return (
            <Name key={c.id} c={c} className="block px-[10%]">
              {text}
              {plates.map(({ n, off }) => (
                <span
                  key={n}
                  className="mb-[2.2px] block h-[8.4px] rounded-[4px] lg:mb-[3.4px] lg:h-[14.6px] lg:rounded-[6px]"
                  style={{
                    transform: `translateX(${off}%)`,
                    ...(c.state === "next" ? { border: "2px solid var(--next)" } : { background: css(paint), opacity: known ? 1 : 0.45 }),
                  }}
                />
              ))}
            </Name>
          );
        })}
      </div>
      <div className="absolute inset-0 -z-0 pointer-events-none">
        <div className="absolute inset-y-0 w-0.5 bg-hot lg:w-[2.5px]" style={{ left: `${(past / places) * 100}%` }} />
        <div className="absolute -top-7 -translate-x-1/2 text-[15px] font-[650] lg:text-[18px]" style={{ left: `${(past / places) * 100}%` }}>
          Today
        </div>
      </div>
    </div>
  );
}

/** The exercises as a chain, the heaviest first. A yellow one has no name on Garmin. */
export function Peaks({ peaks, label }: { peaks: readonly ExercisePeak[]; label: string }) {
  return (
    <div role="img" aria-label={label} className="overflow-x-clip">
      <Picture of={peaksDrawing(peaks, false)} className="h-[clamp(170px,26svh,230px)] w-full lg:hidden" />
      <div className="mx-9 max-lg:hidden">
        <Picture of={peaksDrawing(peaks, true)} className="block h-[clamp(240px,40svh,440px)] w-full" />
      </div>
    </div>
  );
}

export function PeaksWords({ peaks }: { peaks: readonly ExercisePeak[] }) {
  const wide = peaks.slice(0, 8);
  const word = (p: ExercisePeak) => (p.garmin ? p.garmin : "no name on Garmin");
  return (
    <>
      <ul className="mx-9 grid grid-rows-[auto_auto_auto] pt-7 max-lg:hidden" style={{ gridTemplateColumns: `repeat(${Math.max(4, wide.length)}, minmax(0, 1fr))` }}>
        {wide.map((p) => (
          <li key={p.name} className="row-span-3 grid min-w-0 grid-rows-subgrid px-2 text-center">
            <span className="line-clamp-3 text-[18px] font-[600] leading-tight">{p.name}</span>
            <span className="big mt-3 text-[clamp(24px,2.2vw,32px)]">{p.value && <Value text={p.value} />}</span>
            <span className={`mt-1.5 text-[17px] leading-snug ${p.garmin ? "" : "font-[650] text-hot"}`}>{word(p)}</span>
          </li>
        ))}
      </ul>
      <ul className="edge pt-3 lg:hidden">
        {peaks.slice(0, 6).map((p) => (
          <li key={p.name} className="flex items-center justify-between gap-4 py-[7px]">
            <span className="min-w-0">
              <span className="block truncate text-[18px] font-[600] leading-snug">{p.name}</span>
              <span className={`block text-[15px] leading-snug ${p.garmin ? "" : "font-[650] text-hot"}`}>{word(p)}</span>
            </span>
            {p.value && (
              <span className="big shrink-0 text-[24px]">
                <Value text={p.value} />
              </span>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

/** What was lifted, as towers of plates. An empty tower is a workout that is still ahead. */
export function Towers({ columns, plate, label }: { columns: readonly Column[]; plate: number; label: string }) {
  return (
    <div role="group" aria-label={label} className="overflow-x-clip pt-8">
      <TowersDrawing columns={columns} most={7} plate={plate} className="mx-3 min-h-[230px] lg:hidden" />
      <TowersDrawing columns={columns} most={8} plate={plate} className="mx-9 min-h-[360px] max-lg:hidden" />
    </div>
  );
}

export function TowersWords({ columns }: { columns: readonly Column[] }) {
  const { shown, places } = split(columns, 8);
  const newest = shown.filter((c) => c.state !== "next").at(-1)?.id;
  const phone = split(columns, 7);
  return (
    <>
      <div className="mx-9 grid pt-4 max-lg:hidden" style={{ gridTemplateColumns: `repeat(${places}, minmax(0, 1fr))` }}>
        {shown.map((c) => (
          <Name key={c.id} c={c} className="min-w-0 px-2 text-center">
            <span className={`block truncate text-[clamp(16px,1.4vw,19px)] group-hover:underline ${c.id === newest ? "font-[750]" : "font-[560]"}`}>{c.name}</span>
            <span className="block text-[17px]">{c.day}</span>
            <span className={`block text-[17px] ${wordClass(c.state)}`}>{c.word}</span>
          </Name>
        ))}
      </div>
      <div className="mx-3 grid pt-2 lg:hidden" style={{ gridTemplateColumns: `repeat(${phone.places}, minmax(0, 1fr))` }} aria-hidden="true">
        {phone.shown.map((c) => (
          <span key={c.id} className={`text-center text-[16px] ${c.id === newest ? "font-[750]" : ""}`}>
            {/\d+/.exec(c.day)?.[0]}
          </span>
        ))}
      </div>
    </>
  );
}

function OneDrawing({ sets, state, wide, value, cloud, behind }: { behind?: DrawnSet[][]; sets: DrawnSet[]; state: DrawnState; wide: boolean; value: string | null; cloud?: Weather }) {
  const drawing = oneDrawing(sets, state, wide, undefined, behind);
  const { left, up } = drawing.top;
  return (
    <div className={`relative mt-6 ${wide ? "h-[clamp(280px,48svh,560px)] max-lg:hidden" : "h-[clamp(240px,38svh,340px)] lg:hidden"}`}>
      <Picture of={drawing} className="absolute inset-0 size-full" />
      {value && sets.length > 0 && (
        <div
          className={`absolute -translate-x-1/2 whitespace-nowrap font-[650] ${wide ? "text-[22px]" : "text-[17px]"}`}
          style={{ left: `clamp(48px, ${left * 100}%, calc(100% - 48px))`, bottom: `calc(${up * 100}% + 4px)` }}
        >
          {value}
        </div>
      )}
      {/* The cloud keeps away from the highest mountain, so its weight can be read. */}
      {cloud && <Cloud {...cloud} left={left > 0.5} />}
    </div>
  );
}

/** One workout. Every mountain is a set, from the first to the last. */
export function OneWorkout({ sets, state, value, label, cloud, behind }: { behind?: DrawnSet[][]; sets: DrawnSet[]; state: DrawnState; value: string | null; label: string; cloud?: Weather }) {
  return (
    <div role="img" aria-label={label} className="relative overflow-x-clip">
      <OneDrawing sets={sets} state={state} value={value} cloud={cloud} behind={behind} wide />
      <OneDrawing sets={sets} state={state} value={value} cloud={cloud} behind={behind} wide={false} />
    </div>
  );
}

/** A few sets as small mountains on the dark floor, in the light blues of the night. */
export function SmallRange({ sets, className }: { sets: DrawnSet[]; className: string }) {
  const [w, h] = [sets.length * 44 + 26, 84];
  const all = mountains(sets, { x0: 13, x1: w - 13, height: h * 0.98, slope: 0.12, scale: scaleOf([sets]) });
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className={`block ${className}`} style={{ "--m1": "#35b0f5", "--m2": "#66c7fb", "--m3": "#1e8ed2" } as React.CSSProperties} aria-hidden="true">
      {range(all, h, "plan").map((s, i) => <path key={i} d={s.d} fill={css(s.fill)} />)}
    </svg>
  );
}

/** The free part at each side of an outline. The foot of the first and the last mountain stands in it. */
const SIDE = 0.05;

/** The outline of one routine, for a row or a card. */
export function Outline({ sets, scale, className, stroke = "var(--next)" }: { sets: DrawnSet[]; scale: Scale; className: string; stroke?: string }) {
  const [w, h] = [370, 170];
  const all = sets.length ? mountains(sets, { x0: w * SIDE, x1: w * (1 - SIDE), height: h * 0.98, slope: 0.3, scale }) : hill({ x0: 0, x1: w, height: h });
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className={`block overflow-visible ${className}`} aria-hidden="true">
      <path d={outlinePath(all, h)} fill="none" stroke={stroke} strokeWidth={2.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Where the highest point of an outline stands, from the left and from the top, as shares of its box. */
export function summit(sets: DrawnSet[], scale: Scale): { left: number; top: number } {
  if (!sets.length) return { left: 0.5, top: 0.58 };
  let at = 0;
  sets.forEach((s, i) => {
    if (share(s, scale) > share(sets[at], scale)) at = i;
  });
  return { left: SIDE + ((1 - 2 * SIDE) * (at + 0.5)) / sets.length, top: 1 - 0.98 * (0.09 + 0.91 * share(sets[at], scale)) };
}

function Cloud({ kind, lines, left }: Weather & { left: boolean }) {
  return (
    <div className={`pointer-events-none absolute top-2 w-[170px] lg:w-[330px] ${left ? "left-2 lg:left-[12%]" : "right-2 lg:right-[12%]"}`} aria-hidden="true">
      <Picture of={cloudDrawing(kind)} className="block w-full" />
      <svg viewBox="0 0 320 290" className="absolute inset-0 size-full">
        {lines.map((line, i) => (
          <text key={line} x={160} y={92 + 30 * i} fill="#081038" fontSize={22} fontWeight={650} textAnchor="middle">
            {line}
          </text>
        ))}
      </svg>
    </div>
  );
}

/**
 * Hevy and Garmin as two mountains. The cable between them is a row of dots until both are
 * connected, a mountain gets its snow when its own side is, and then the cable car goes.
 */
export function CableCar({ hevy, garmin }: { hevy: boolean; garmin: boolean }) {
  const label = hevy && garmin ? "Hevy and Garmin are connected" : `Hevy is ${hevy ? "" : "not "}connected, Garmin is ${garmin ? "" : "not "}connected`;
  return (
    <div role="img" aria-label={label} className="overflow-x-clip">
      <Picture of={cableDrawing(hevy, garmin, false)} className="block w-full md:hidden" />
      <Picture of={cableDrawing(hevy, garmin, true)} className="block max-h-[340px] w-full max-md:hidden" />
    </div>
  );
}
