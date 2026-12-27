/**
 * How a workout gets from Hevy to Garmin, as a picture that moves. lib/look/way-picture.ts says what
 * stands in it, and lib/look/way.ts when each part with `data-way` moves. The phone app draws the same.
 *
 * A page that is scrolled away from the picture does no work for it (`.way` in globals.css).
 */
import { withBasePath } from "@/lib/base-path";
import { wayStyle } from "@/lib/look/way";
import { cap, HIGH, PARTS, PLACES, STANDS, STANDS_STILL, WAY_LABEL, wayWords, WIDE, type Drawn, type Part, type WayPaint } from "@/lib/look/way-picture";

const paint = (p: WayPaint): string => (p.startsWith("#") ? p : `var(--${p})`);

const Shapes = ({ of }: { of: readonly Drawn[] }) =>
  of.map((s, i) =>
    "d" in s ? (
      <path
        key={i}
        d={s.d}
        fill={s.fill ? paint(s.fill) : "none"}
        opacity={s.see}
        {...(s.stroke && { stroke: paint(s.stroke), strokeWidth: s.width })}
        {...(s.round && { strokeLinecap: "round", strokeLinejoin: "round" })}
      />
    ) : (
      <text key={i} x={s.x} y={s.y} fontSize={s.size} fontWeight={s.weight} textAnchor={s.anchor} {...(s.fill === "hill" ? { className: "way-name" } : { fill: paint(s.fill) })}>
        {s.words}
      </text>
    ),
  );

const Parts = ({ of }: { of: readonly Part[] }) =>
  of.map((p) => (
    <g key={p.move} data-way={p.move} className={p.moving && "way-moving"}>
      <Shapes of={p.shapes} />
      {p.parts && <Parts of={p.parts} />}
    </g>
  ));

/** A little mountain in the three states of a workout, for the words that explain the colours. */
const STATES = {
  waits: ["var(--hot)", "var(--hot-3)"],
  garmin: ["#35b0f5", "#1e8ed2"],
  failed: ["var(--red-2)", "var(--red-3)"],
};

export function Way({ names }: { names: number }) {
  const { title, steps, states } = wayWords(names);
  return (
    <section aria-labelledby="way-title" className="way">
      <style dangerouslySetInnerHTML={{ __html: wayStyle() }} />
      <div className="sky mt-14 overflow-x-clip pt-9">
        <h2 id="way-title" className="part edge">
          {title}
        </h2>
        <div role="img" aria-label={WAY_LABEL}>
          <div className="way-camera" data-way="camera">
            <svg viewBox={`0 0 ${WIDE} ${HIGH}`} className="block h-auto w-full overflow-visible" aria-hidden="true">
              <g id="way" style={{ fontFeatureSettings: '"tnum"' }}>
                <Shapes of={STANDS} />
                <g className="way-still">
                  <Shapes of={STANDS_STILL} />
                </g>
                <Parts of={PARTS} />
              </g>
            </svg>
          </div>
          {/* A narrow screen without movement shows the three places below each other. */}
          <div className="way-stills">
            {PLACES.map((place) => (
              <svg key={place[0]} viewBox={place.join(" ")} className="block w-full border-b-8 border-floor" aria-hidden="true">
                <use href="#way" />
              </svg>
            ))}
          </div>
        </div>
      </div>
      <ol className="way-steps edge pt-6 lg:pt-8">
        {steps.map((s, i) => (
          <li key={s.title} className="relative py-2 pl-5 lg:pb-0 lg:pl-0 lg:pt-5" data-way={`words${i + 1}`}>
            <span className="absolute inset-y-2 left-0 w-1 bg-line lg:inset-x-0 lg:bottom-auto lg:top-0 lg:h-1 lg:w-auto" aria-hidden="true">
              <span data-way={`step${i + 1}`} className="absolute inset-0 bg-hot" />
            </span>
            <span className="block text-[18px] font-[650] leading-snug">{s.title}</span>
            <span className="block text-[16px] leading-snug text-soft lg:mt-1.5">{s.text}</span>
          </li>
        ))}
      </ol>
      <ul className="edge flex flex-wrap gap-x-10 gap-y-3 pt-7 max-lg:flex-col">
        {states.map(({ state, text }) => (
          <li key={state} className="flex items-center gap-3">
            <svg viewBox="0 0 48 34" className="w-12 shrink-0" aria-hidden="true">
              <path d="M0,34L24,0L48,34Z" fill={STATES[state][0]} />
              <path d="M24,0L48,34H28Z" fill={STATES[state][1]} />
              {state === "garmin" && <path d={cap(24, 0, 8, 11.3)} fill="#fff" />}
            </svg>
            <span>{text}</span>
          </li>
        ))}
      </ul>
      <p className="edge pb-4 pt-3 text-[16px] text-soft">
        You choose the names that it does not know under{" "}
        <a className="link" href={withBasePath("/mappings")}>
          Exercises
        </a>
        , and you can switch the heart rate off in the{" "}
        <a className="link" href={withBasePath("/settings")}>
          settings
        </a>
        .
      </p>
    </section>
  );
}
