/**
 * How a workout gets from Hevy to Garmin, as a picture that moves.
 *
 * The three sets checked in Hevy become three mountains in the cable car. At hevy2garmin the exercise
 * gets the name that Garmin uses, and the heart rate of the watch and the calories come in. On
 * Garmin the workout gets its snow. The story and the order are those of the program, so change them
 * together: fetch, map the exercises, heart rate and calories, upload.
 *
 * Everything here is drawn as it stands without movement, which is what a visitor sees whose device
 * asks for less motion. lib/look/way.ts says when each part with `data-way` moves. A page that is
 * scrolled away from the picture does no work for it (`.way` in globals.css).
 */
import { withBasePath } from "@/lib/base-path";
import { HEART_WAY, HEARTS, wayStyle } from "@/lib/look/way";

const [CABLE, BASE] = [92, 470];
/** The middle of the three stations. */
const [A, M, B] = [424, 720, 1016];
const SETS = [
  { kg: 80, reps: 8, h: 36 },
  { kg: 85, reps: 6, h: 46 },
  { kg: 90, reps: 4, h: 58 },
] as const;
const BEAT = "M0,14h22l5,-8 5,14 6,-22 7,26 6,-10h16l5,-8 5,14 6,-22 7,26 6,-10h16l5,-8 5,14 6,-22 7,26 6,-10h20";
const HEART = "M0,9C-11,1 -9,-8 -4,-8C-1,-8 0,-5 0,-4C0,-5 1,-8 4,-8C9,-8 11,1 0,9Z";

/** Snow on the top of a mountain, `w` to each side and `d` down, with a jagged edge. */
const cap = (x: number, top: number, w: number, d: number): string =>
  `M${x},${top}l${w},${d}l${-w * 0.6},${-d * 0.25}l${-w * 0.4},${d * 0.35}l${-w * 0.4},${-d * 0.35}l${-w * 0.6},${d * 0.25}Z`;

function Hill({ x, snow }: { x: number; snow?: boolean }) {
  const [h, half] = [204, 236];
  const top = BASE - h;
  return (
    <>
      <path d={`M${x},${top + 4}V${CABLE}`} stroke="var(--ink)" strokeWidth={6} />
      <path d={`M${x - half},${BASE}L${x},${top}L${x + half},${BASE}Z`} fill="var(--m1)" />
      <path d={`M${x},${top}L${x + half},${BASE}H${x + 38}Z`} fill="var(--m3)" />
      {snow && <path data-way="snow" d={cap(x, top, 74, 64)} fill="var(--snow)" />}
    </>
  );
}

/** A telephone with the name of its app. */
function Phone({ x, name, children }: { x: number; name: string; children: React.ReactNode }) {
  return (
    <g transform={`translate(${x},108)`}>
      <rect width={210} height={346} rx={28} fill="#fff" />
      <rect x={8} y={8} width={194} height={330} rx={21} fill="var(--floor)" />
      <text x={22} y={52} fontSize={28} fontWeight={700} fill="var(--on)">
        {name}
      </text>
      {children}
    </g>
  );
}

function HevyPhone() {
  return (
    <Phone x={74} name="Hevy">
      <text x={22} y={90} fontSize={17} fill="var(--on)">
        Bench Press (Barbell)
      </text>
      {SETS.map((s, i) => (
        <g key={s.kg} transform={`translate(22,${128 + i * 42})`}>
          <text fontSize={20} fontWeight={650} fill="var(--on)">
            {s.kg} kg × {s.reps}
          </text>
          <circle cx={152} cy={-7} r={12.5} fill="none" stroke="var(--on-soft)" strokeWidth={2} />
          <g data-way={`check${i + 1}`}>
            <circle cx={152} cy={-7} r={14} fill="var(--hot)" />
            <path d="M146,-7l5,5l8,-10" fill="none" stroke="var(--cabin)" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
          </g>
        </g>
      ))}
      <rect x={22} y={270} width={166} height={46} rx={12} fill="var(--on)" />
      <rect data-way="finish" x={22} y={270} width={166} height={46} rx={12} fill="var(--hot)" />
      <text x={105} y={300} fontSize={20} fontWeight={650} textAnchor="middle" fill="var(--cabin)">
        Finish
      </text>
    </Phone>
  );
}

function GarminPhone() {
  return (
    <Phone x={1156} name="Garmin">
      <g data-way="arrived">
        <text x={22} y={90} fontSize={17} fill="var(--on)">
          Barbell Bench Press
        </text>
        {SETS.map((s, i) => {
          const [x, h, top] = [48 + i * 54, s.h * 1.75, 214 - s.h * 1.75];
          return (
            <g key={s.kg}>
              <path d={`M${x - 34},214L${x},${top}L${x + 34},214Z`} fill="#35b0f5" />
              <path d={cap(x, top, 11, h * 0.32)} fill="#fff" />
              <text x={x} y={236} fontSize={16} fontWeight={650} textAnchor="middle" fill="var(--on)">
                {s.kg}
              </text>
            </g>
          );
        })}
        <path d={BEAT} transform="translate(22,248)" fill="none" stroke="#fff" strokeWidth={2.5} strokeLinejoin="round" />
        <text x={22} y={314} fontSize={28} fontWeight={700} fill="var(--on)">
          312 kcal
        </text>
      </g>
    </Phone>
  );
}

/** The watch, with the hearts that go from it to the cable car. */
function Watch() {
  return (
    <>
      <g transform="translate(872,350)">
        <rect x={15} y={-24} width={50} height={136} rx={12} fill="var(--next)" opacity={0.55} />
        <rect width={80} height={88} rx={24} fill="#fff" />
        <rect x={7} y={7} width={66} height={74} rx={18} fill="var(--floor)" />
        <path d={HEART} transform="translate(40,30) scale(1.5)" fill="#fff" />
        <text x={40} y={68} fontSize={20} fontWeight={700} textAnchor="middle" fill="var(--on)">
          128
        </text>
      </g>
      {HEARTS.map((f, i) => (
        <g key={f} data-way={`heart${i + 1}`}>
          <path d={HEART} transform={`translate(${908 + HEART_WAY[0] * f},${318 + HEART_WAY[1] * f}) scale(1.35)`} fill="#fff" />
        </g>
      ))}
    </>
  );
}

/** The cable car. What it carries comes in one part after the other. */
function Cabin({ x, children }: { x: number; children: React.ReactNode }) {
  return (
    <>
      <path d={`M${x},${CABLE}v28`} stroke="var(--ink)" strokeWidth={5} />
      <circle cx={x} cy={CABLE} r={7} fill="var(--ink)" />
      <g transform={`translate(${x - 118},118)`}>
        <rect width={236} height={154} rx={20} fill="var(--hot)" />
        <rect x={10} y={38} width={216} height={106} rx={12} fill="var(--floor)" />
        {children}
      </g>
    </>
  );
}

const NAME = { x: 118, y: 27, textAnchor: "middle", fontSize: 19, fontWeight: 650, fill: "var(--cabin)" } as const;
/** Each set as a mountain with its weight. It comes out of the row in which the set was checked. */
const SetPeaks = ({ move }: { move?: boolean }) =>
  SETS.map((s, i) => (
    <g key={s.kg} data-way={move ? `peak${i + 1}` : undefined}>
      <path d={`M${15 + i * 38},100l25,${-s.h}l25,${s.h}Z`} fill={i === 1 ? "#fff" : "#cfe2ff"} />
      <text x={40 + i * 38} y={117} fontSize={16} fontWeight={650} textAnchor="middle" fill="var(--on)">
        {s.kg}
      </text>
    </g>
  ));

function MovingCabin() {
  return (
    <g data-way="ride">
      <g data-way="sag">
        <Cabin x={M}>
          <text className="way-moving" data-way="before" {...NAME}>
            Bench Press (Barbell)
          </text>
          <text data-way="after" {...NAME}>
            Barbell Bench Press
          </text>
          <SetPeaks move />
          <g transform="translate(26,125) scale(1.14,.68)">
            <path data-way="line" d={BEAT} fill="none" stroke="#fff" strokeWidth={2.5} strokeLinejoin="round" />
          </g>
          <g data-way="kcal" fontWeight={700} textAnchor="middle" fill="var(--hot)">
            <text x={184} y={78} fontSize={26}>
              312
            </text>
            <text x={184} y={98} fontSize={17}>
              kcal
            </text>
          </g>
        </Cabin>
      </g>
    </g>
  );
}

/** The two names of the exercise, on a sign over the middle station. */
function Sign() {
  return (
    <g data-way="sign">
      <path d={`M${M},${CABLE}V60`} stroke="var(--ink)" strokeWidth={6} />
      <rect x={M - 226} y={14} width={452} height={50} rx={12} fill="var(--floor)" />
      <g fontSize={18} fontWeight={650}>
        <text x={M - 210} y={45} fill="var(--on)">
          Bench Press (Barbell)
        </text>
        <path d={`M${M - 10},39h24m-8,-8l8,8l-8,8`} fill="none" stroke="var(--hot)" strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" />
        <text x={M + 210} y={45} textAnchor="end" fill="var(--hot)">
          Barbell Bench Press
        </text>
      </g>
    </g>
  );
}

const FLAKES = [[-196, 40], [-160, 96], [-142, 6], [-92, 118], [-40, 132], [28, 124], [72, 138], [104, 108], [-118, 60], [-176, 150]] as const;

function Drawing() {
  const between = (from: number, to: number) => `Q${(from + to) / 2},${CABLE + 68} ${to},${CABLE}`;
  return (
    <g id="way" style={{ fontFeatureSettings: '"tnum"' }}>
      <Hill x={A} />
      <Hill x={B} snow />
      <Hill x={M} />
      <path d={`M${A - 250},${BASE}L${A},${CABLE}${between(A, M)}${between(M, B)}L${B + 250},${BASE}`} fill="none" stroke="var(--ink)" strokeWidth={4} />
      {[(A + M) / 2, (M + B) / 2].map((x) => (
        <path key={x} d={`M${x - 7},${CABLE + 23}l12,11l-12,11`} fill="none" stroke="var(--ink)" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
      ))}
      <text className="way-name" x={M} y={418} fontSize={32} fontWeight={700} textAnchor="middle">
        hevy2garmin
      </text>
      <HevyPhone />
      <GarminPhone />
      <Watch />
      <Sign />
      <g className="way-moving" data-way="flakes">
        {FLAKES.map(([x, y]) => (
          <circle key={x} cx={B + x} cy={130 + y} r={5.5} fill="#fff" />
        ))}
      </g>
      <g className="way-still">
        <Cabin x={A}>
          <text {...NAME}>Bench Press (Barbell)</text>
          <SetPeaks />
        </Cabin>
      </g>
      <MovingCabin />
    </g>
  );
}

const LABEL =
  "Three sets checked in Hevy become three mountains in a cable car. It goes to hevy2garmin, where the exercise gets the name that Garmin uses, and where the heart rate of the watch and the calories come in. Then it goes to Garmin, where the workout stands with snow on it.";

/** A little mountain in the three states of a workout, for the words that explain the colours. */
function State({ fill, side, snow, children }: { fill: string; side: string; snow?: boolean; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-3">
      <svg viewBox="0 0 48 34" className="w-12 shrink-0" aria-hidden="true">
        <path d="M0,34L24,0L48,34Z" fill={fill} />
        <path d="M24,0L48,34H28Z" fill={side} />
        {snow && <path d={cap(24, 0, 8, 11.3)} fill="#fff" />}
      </svg>
      <span>{children}</span>
    </li>
  );
}

export function Way({ names }: { names: number }) {
  const steps = [
    { title: "You finish a workout in Hevy", text: "Every set becomes a mountain, and more weight makes it higher." },
    { title: "hevy2garmin fetches it", text: "It does that on its schedule, or when you press Sync now." },
    { title: "The exercises get Garmin's names", text: `It knows ${names} names from Hevy.` },
    { title: "Heart rate and calories come in", text: "Your watch has the heart rate, and hevy2garmin counts the calories from it. Without one it takes 90 beats a minute." },
    { title: "hevy2garmin puts it on Garmin", text: "There the workout gets its snow." },
  ];
  return (
    <section aria-labelledby="way-title" className="way">
      <style dangerouslySetInnerHTML={{ __html: wayStyle() }} />
      <div className="sky mt-14 overflow-x-clip pt-9">
        <h2 id="way-title" className="part edge">
          How a workout gets to Garmin
        </h2>
        <div role="img" aria-label={LABEL}>
          <div className="way-camera" data-way="camera">
            <svg viewBox="0 0 1440 470" className="block h-auto w-full overflow-visible" aria-hidden="true">
              <Drawing />
            </svg>
          </div>
          {/* A narrow screen without movement shows the three places below each other. */}
          <div className="way-stills">
            {[`70 80 474 390`, `492 0 474 470`, `896 80 474 390`].map((place) => (
              <svg key={place} viewBox={place} className="block w-full border-b-8 border-floor" aria-hidden="true">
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
        <State fill="var(--hot)" side="var(--hot-3)">
          Yellow means that it waits in Hevy.
        </State>
        <State fill="#35b0f5" side="#1e8ed2" snow>
          Snow means that it is on Garmin.
        </State>
        <State fill="var(--red-2)" side="var(--red-3)">
          Red means that it did not arrive. Open it and send it again.
        </State>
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
