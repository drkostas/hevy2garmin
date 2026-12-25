/**
 * The pictures of the pages (#917): a chain of mountains, towers of plates, one workout, and the
 * cable car. They hold no state and render on the server.
 *
 * A picture is drawn once at a fixed size and stretched to the width it gets, so nothing with a
 * round shape or with letters stands inside a stretched drawing. Those are laid over it.
 */
import { IntentLink } from "@/components/intent-link";
import type { DrawnState } from "@/lib/drawn-workouts";
import {
  highest,
  hill,
  mountainPath,
  mountains,
  outlinePath,
  platesOf,
  scaleOf,
  share,
  snowPath,
  type DrawnSet,
  type Mountain,
  type Scale,
} from "@/lib/look/mountains";

const BLUE = ["var(--m1)", "var(--m2)", "var(--m3)"];
const YELLOW = ["var(--hot)", "var(--hot-2)", "var(--hot-3)"];
const RED = ["var(--red)", "var(--red-2)", "var(--red-3)"];
/** Snow says that a workout is on Garmin, yellow that it waits, red that it did not arrive. */
const PAINT: Record<DrawnState, { colours: string[]; snow: boolean }> = {
  garmin: { colours: BLUE, snow: true },
  waits: { colours: YELLOW, snow: false },
  failed: { colours: RED, snow: false },
  left: { colours: BLUE, snow: false },
  next: { colours: BLUE, snow: false },
};

function Range({ all, base, state }: { all: Mountain[]; base: number; state: DrawnState }) {
  const { colours, snow } = PAINT[state];
  return [...all]
    .sort((a, b) => b.h - a.h)
    .map((m, i) => (
      <g key={i}>
        <path d={mountainPath(m, base)} fill={colours[m.e % colours.length]} />
        {snow && <path d={snowPath(m, base)} fill="var(--snow)" />}
      </g>
    ));
}

/** A workout that is still ahead. */
function Ahead({ all, base, wide }: { all: Mountain[]; base: number; wide: boolean }) {
  return <path d={outlinePath(all, base)} fill="var(--sky)" stroke="var(--next)" strokeWidth={wide ? 3 : 1.8} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />;
}

/** A workout with everything the chain and the towers say about it. */
export interface Column {
  id: string;
  /** Where a press on it goes. A planned workout has no page of its own. */
  href: string | null;
  name: string;
  fullName: string;
  day: string;
  state: DrawnState;
  /** Under the name, such as "on Garmin". */
  word: string;
  sets: DrawnSet[];
  /** The number under it, "82.5 kg", or null when nobody knows it. */
  value: string | null;
  lifted: number | null;
  liftedText: string | null;
}

const COLUMN = 168;

/** The columns of a picture: the past, then at least one place for what comes. */
export function split(columns: readonly Column[], most: number): { shown: Column[]; past: number; places: number } {
  const next = columns.filter((c) => c.state === "next").slice(0, Math.max(1, Math.floor(most * 0.4)));
  const past = columns.filter((c) => c.state !== "next").slice(-(most - Math.max(1, next.length)));
  const shown = [...past, ...next];
  // A new user has one workout or two. The picture keeps room for the next ones.
  return { shown, past: past.length, places: Math.max(shown.length + (next.length ? 0 : 1), Math.min(5, most)) };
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

/** Where nobody has a workout yet, this shape stands for the first one. It is an outline, like every workout ahead. */
const FIRST: DrawnSet[] = [60, 100, 75].map((kg, e) => ({ e, kg, reps: 1, secs: null }));

function ChainDrawing({ columns, most, height, slope, className }: { columns: readonly Column[]; most: number; height: number; slope: number; className: string }) {
  const { shown, past, places } = split(columns, most);
  const scale = scaleOf(shown.map((c) => c.sets));
  const w = most === 8 ? COLUMN : 66;
  const top = height * 0.91;
  const draw = (c: Column, i: number): Mountain[] => {
    const next = c.state === "next";
    const at = { x0: (i + (next ? 0.2 : 0.04)) * w, x1: (i + (next ? 0.96 : 0.86)) * w, height: top };
    return c.sets.length ? mountains(highest(c.sets, scale), { ...at, slope, scale }) : hill(at);
  };
  // Lower workouts stand in front, and what is ahead stands behind what is done.
  const order = shown
    .map((c, i) => ({ c, i, all: draw(c, i) }))
    .sort((a, b) => Number(b.c.state === "next") - Number(a.c.state === "next") || Math.max(...b.all.map((m) => m.h)) - Math.max(...a.all.map((m) => m.h)));
  return (
    <div className={`relative ${className}`}>
      <svg viewBox={`0 0 ${places * w} ${height}`} preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" aria-hidden="true">
        {shown.length === 0 && (
          <Ahead all={mountains(FIRST, { x0: w * 1.2, x1: w * 3.8, height: top * 0.86, slope: slope * 1.6, scale: scaleOf([FIRST]) })} base={height} wide={most === 8} />
        )}
        {order.map(({ c, all }) =>
          c.state === "next" ? (
            <Ahead key={c.id} all={all} base={height} wide={most === 8} />
          ) : (
            <g key={c.id}>
              <Range all={all} base={height} state={c.state} />
            </g>
          ),
        )}
      </svg>
      <Today at={past} places={places} />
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
      <ChainDrawing columns={columns} most={6} height={190} slope={0.13} className="h-[clamp(170px,26svh,230px)] lg:hidden" />
      <div className="mx-9 max-lg:hidden">
        <ChainDrawing columns={columns} most={8} height={390} slope={0.16} className="h-[clamp(260px,43svh,480px)]" />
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
          const colour = c.state === "waits" ? "var(--hot)" : c.state === "failed" ? "var(--red)" : c.id === newest && c.state === "garmin" ? "var(--hot)" : "var(--m1)";
          const count = c.lifted ? platesOf(c.lifted, plate) : 1;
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
              {Array.from({ length: count }, (_, j) => {
                // The highest plate first. A hand that stacks plates is never exact.
                const n = count - j;
                const off = (((7 * (i + 3) * (n + 4)) % 11) - 5) * 0.6;
                const known = c.lifted !== null;
                return (
                  <span
                    key={n}
                    className="mb-[2.2px] block h-[8.4px] rounded-[4px] lg:mb-[3.4px] lg:h-[14.6px] lg:rounded-[6px]"
                    style={{
                      transform: `translateX(${off}%)`,
                      ...(c.state === "next" ? { border: "2px solid var(--next)" } : { background: colour, opacity: known ? 1 : 0.45 }),
                    }}
                  />
                );
              })}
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

/** One exercise as one mountain. */
export interface ExercisePeak {
  name: string;
  best: DrawnSet;
  value: string | null;
  /** The name Garmin has for it, or null. */
  garmin: string | null;
}

function PeaksDrawing({ peaks, most, height, className }: { peaks: readonly ExercisePeak[]; most: number; height: number; className: string }) {
  const shown = peaks.slice(0, most);
  const w = 168;
  const scale = scaleOf([shown.map((p) => p.best)]);
  const all = shown.map((p, i) => ({ p, m: mountains([{ ...p.best, e: i }], { x0: (i + 0.02) * w, x1: (i + 0.98) * w, height: height * 0.94, slope: most === 6 ? 0.34 : 0.2, scale })[0] }));
  return (
    <svg viewBox={`0 0 ${Math.max(shown.length, Math.min(4, most)) * w} ${height}`} preserveAspectRatio="none" className={`w-full overflow-visible ${className}`} aria-hidden="true">
      {all
        .sort((a, b) => b.m.h - a.m.h)
        .map(({ p, m }) => (
          <Range key={p.name} all={[m]} base={height} state={p.garmin ? "garmin" : "waits"} />
        ))}
    </svg>
  );
}

/** The exercises as a chain, the heaviest first. A yellow one has no name on Garmin. */
export function Peaks({ peaks, label }: { peaks: readonly ExercisePeak[]; label: string }) {
  return (
    <div role="img" aria-label={label} className="overflow-x-clip">
      <PeaksDrawing peaks={peaks} most={6} height={300} className="h-[clamp(170px,26svh,230px)] lg:hidden" />
      <div className="mx-9 max-lg:hidden">
        <PeaksDrawing peaks={peaks} most={8} height={390} className="block h-[clamp(240px,40svh,440px)]" />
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

/** On its own page a workout that waits keeps its blue. The cloud over it says that the snow is still to come. */
const alone = (state: DrawnState): DrawnState => (state === "waits" ? "left" : state);

interface Weather {
  kind: "snow" | "thunder";
  lines: [string, string];
}

function OneDrawing({ sets, state, scale, wide, value, cloud }: { sets: DrawnSet[]; state: DrawnState; scale: Scale; wide: boolean; value: string | null; cloud?: Weather }) {
  const [w, height] = wide ? [1440, 440] : [390, 330];
  const box = { x0: wide ? 60 : 10, x1: wide ? 1380 : 380, height: height * 0.95 };
  const all = sets.length ? mountains(sets, { ...box, slope: wide ? 0.32 : 0.14, scale }) : hill(box);
  const top = [...all].sort((a, b) => b.h - a.h || b.x - a.x)[0];
  return (
    <div className={`relative mt-6 ${wide ? "h-[clamp(280px,48svh,560px)] max-lg:hidden" : "h-[clamp(240px,38svh,340px)] lg:hidden"}`}>
      <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" aria-hidden="true">
        {state === "next" ? (
          <path d={outlinePath(all, height)} fill="none" stroke="var(--next)" strokeWidth={3} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        ) : (
          <Range all={all} base={height} state={alone(state)} />
        )}
      </svg>
      {value && sets.length > 0 && (
        <div
          className={`absolute -translate-x-1/2 whitespace-nowrap font-[650] ${wide ? "text-[22px]" : "text-[17px]"}`}
          style={{ left: `clamp(48px, ${(top.x / w) * 100}%, calc(100% - 48px))`, bottom: `calc(${(top.h / height) * 100}% + 4px)` }}
        >
          {value}
        </div>
      )}
      {/* The cloud keeps away from the highest mountain, so its weight can be read. */}
      {cloud && <Cloud {...cloud} left={top.x / w > 0.5} />}
    </div>
  );
}

/** One workout. Every mountain is a set, from the first to the last. */
export function OneWorkout({ sets, state, value, label, cloud }: { sets: DrawnSet[]; state: DrawnState; value: string | null; label: string; cloud?: Weather }) {
  const scale = scaleOf([sets]);
  return (
    <div role="img" aria-label={label} className="relative overflow-x-clip">
      <OneDrawing sets={sets} state={state} scale={scale} value={value} cloud={cloud} wide />
      <OneDrawing sets={sets} state={state} scale={scale} value={value} cloud={cloud} wide={false} />
    </div>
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

const CLOUD = [
  [-0.95, 0.12, 0.4],
  [-0.4, -0.22, 0.58],
  [0.3, -0.1, 0.5],
  [0.92, 0.14, 0.38],
] as const;
const FLAKES = [[-0.9, 0.8], [-0.55, 1.15], [-0.2, 0.78], [0.1, 1.3], [0.42, 0.86], [0.8, 1.12], [-0.75, 1.5], [0.55, 1.55], [-0.1, 1.7]] as const;

/** A cloud over one workout. Snow falls from the one that waits, and lightning from the one that failed. */
function Cloud({ kind, lines, left }: Weather & { left: boolean }) {
  return (
    <svg viewBox="-160 -90 320 290" className={`pointer-events-none absolute top-2 w-[170px] lg:w-[330px] ${left ? "left-2 lg:left-[12%]" : "right-2 lg:right-[12%]"}`} aria-hidden="true">
      {kind === "thunder" ? (
        <path d="M-12,48l44,0l-20,54l36,0l-76,88l20,-66l-32,0z" fill="var(--hot)" />
      ) : (
        FLAKES.map(([x, y]) => <circle key={`${x}${y}`} cx={x * 110} cy={y * 110} r={5} fill="#fff" />)
      )}
      <g fill="#fff">
        {CLOUD.map(([x, y, r]) => (
          <circle key={x} cx={x * 110} cy={y * 110} r={r * 110} />
        ))}
        <rect x={-104.5} y={-11} width={205.7} height={68.2} />
      </g>
      <text x={0} y={2} fill="#081038" fontSize={22} fontWeight={650} textAnchor="middle">
        {lines[0]}
      </text>
      <text x={0} y={32} fill="#081038" fontSize={22} fontWeight={650} textAnchor="middle">
        {lines[1]}
      </text>
    </svg>
  );
}

function Peak({ x, base, h, half, dark, snow }: { x: number; base: number; h: number; half: number; dark: boolean; snow: boolean }) {
  const a = 0.3;
  const y = base - h * (1 - a);
  const top = base - h;
  return (
    <>
      <path d={`M${x - half},${base}L${x},${top}L${x + half},${base}Z`} fill={dark ? "var(--m1)" : "var(--m2)"} />
      <path d={`M${x},${top}L${x + half},${base}H${x + half * 0.16}Z`} fill={dark ? "var(--m3)" : "var(--m1)"} />
      {snow && (
        <path
          d={`M${x},${top}L${x + half * a},${y}L${x + half * 0.14},${y - h * 0.06}L${x + half * 0.03},${y + h * 0.06}L${x - half * 0.13},${y - h * 0.05}L${x - half * a},${y}Z`}
          fill="var(--snow)"
        />
      )}
    </>
  );
}

function CableDrawing({ left, right, phone, className }: { left: boolean; right: boolean; phone: boolean; className: string }) {
  const on = left && right;
  const [w, height, xa, xb, h, half, dip, pole] = phone ? [390, 176, 78, 312, 150, 84, 34, 14] : [1440, 290, 330, 1110, 236, 250, 70, 26];
  const base = height;
  const y = base - h - pole;
  const f = 0.44;
  const x = xa + (xb - xa) * f;
  const cy = y + 4 * dip * f * (1 - f);
  const [cw, ch, gap] = phone ? [34, 24, 9] : [74, 50, 18];
  return (
    <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="xMidYMax meet" className={`block w-full overflow-visible ${className}`} aria-hidden="true">
      <Peak x={xa - (phone ? 44 : 150)} base={base} h={h * 0.56} half={half * 0.62} dark={false} snow={left} />
      <Peak x={xb + (phone ? 44 : 170)} base={base} h={h * 0.62} half={half * 0.66} dark={false} snow={right} />
      <Peak x={xa} base={base} h={h} half={half} dark snow={left} />
      <Peak x={xb} base={base} h={h} half={half} dark snow={right} />
      {[xa, xb].map((p) => (
        <path key={p} d={`M${p},${base - h + 2}v${-pole}`} stroke="var(--ink)" strokeWidth={phone ? 3 : 5} />
      ))}
      <path
        d={`M${xa},${y}Q${(xa + xb) / 2},${y + 2 * dip} ${xb},${y}`}
        fill="none"
        stroke="var(--ink)"
        strokeWidth={phone ? 2 : 3}
        {...(on ? {} : { strokeDasharray: phone ? "2 8" : "2 13", strokeLinecap: "round" as const })}
      />
      {on && (
        <>
          <path d={`M${x},${cy}v${gap}`} stroke="var(--ink)" strokeWidth={phone ? 2 : 4} />
          <rect x={x - cw / 2} y={cy + gap} width={cw} height={ch} rx={phone ? 5 : 10} fill="var(--hot)" />
          {[0, 1, 2].map((i) => (
            <rect key={i} x={x - cw / 2 + cw * (0.1 + i * 0.28)} y={cy + gap + ch * 0.18} width={cw * 0.22} height={ch * 0.36} rx={2} fill="var(--cabin)" />
          ))}
        </>
      )}
    </svg>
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
      <CableDrawing left={hevy} right={garmin} phone className="md:hidden" />
      <CableDrawing left={hevy} right={garmin} phone={false} className="max-h-[340px] max-md:hidden" />
    </div>
  );
}
