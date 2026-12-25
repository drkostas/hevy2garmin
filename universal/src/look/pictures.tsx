/**
 * The pictures of the app. web/lib/look/drawings.ts says which shapes a picture has, and the website
 * draws the same ones, so a workout looks the same in both.
 */
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import {
  cableDrawing,
  chainDrawing,
  cloudDrawing,
  oneDrawing,
  peaksDrawing,
  split,
  towerOf,
  type Column,
  type Drawing,
  type DrawnState,
  type ExercisePeak,
  type Paint,
  type Weather,
} from "../../../web/lib/look/drawings";
import type { DrawnSet } from "../../../web/lib/look/mountains";
import type { Palette } from "./colours";
import { usePalette } from "./palette";
import { Words } from "./words";

const paint = (palette: Palette, p: Paint | "none"): string => (p === "none" ? "none" : palette[p]);
const clamp = (low: number, v: number, high: number): number => Math.min(high, Math.max(low, v));

/** From here on a picture has the shape of the website's wide one. */
const WIDE = 900;

function Picture({ of }: { of: Drawing }) {
  const palette = usePalette();
  return (
    <Svg width="100%" height="100%" viewBox={`0 0 ${of.box[0]} ${of.box[1]}`} preserveAspectRatio={of.round ? "xMidYMax meet" : "none"} style={StyleSheet.absoluteFill}>
      {of.shapes.map((s, i) => (
        <Path
          key={i}
          d={s.d}
          fill={paint(palette, s.fill)}
          {...(s.stroke && { stroke: paint(palette, s.stroke), strokeWidth: s.width, strokeLinejoin: "round" as const, vectorEffect: "non-scaling-stroke" as const })}
          {...(s.dots && { strokeDasharray: s.dots, strokeLinecap: "round" as const })}
        />
      ))}
    </Svg>
  );
}

/** How wide the flag of today is. */
const FLAG = 64;

/** The chain of mountains of the first screen. */
export function Chain({ columns }: { columns: readonly Column[] }) {
  const palette = usePalette();
  const { width, height } = useWindowDimensions();
  const drawing = chainDrawing(columns, width >= WIDE);
  const at = drawing.past / drawing.places;
  // At the right edge the flag turns round, so it stays on the page.
  const flip = (1 - at) * width < FLAG;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={columns.length ? "Your workouts as mountains. The height of a mountain is the heaviest set of an exercise." : "The outline of three mountains, where the first workout will stand."}
      style={{ height: clamp(180, height * 0.27, 260), overflow: "hidden" }}
    >
      <Picture of={drawing} />
      <View style={{ position: "absolute", top: 0, bottom: 0, left: `${at * 100}%`, width: 2, backgroundColor: palette.ink }} />
      <View style={{ position: "absolute", top: 0, width: FLAG, left: at * width - (flip ? FLAG - 2 : 0), backgroundColor: palette.ink, paddingVertical: 2 }}>
        <Words size={15} strong color={palette.sky} numberOfLines={1} maxFontSizeMultiplier={1} style={{ textAlign: "center" }}>
          Today
        </Words>
      </View>
    </View>
  );
}

/** What was lifted, as towers of plates. An empty tower is a workout that is still ahead. */
export function Towers({ columns, plate, onOpen }: { columns: readonly Column[]; plate: number; onOpen: (id: string) => void }) {
  const palette = usePalette();
  const { shown, past, places } = split(columns, 7);
  const newest = shown.filter((c) => c.state !== "next").at(-1)?.id;
  const share = (n: number): `${number}%` => `${(n / places) * 100}%`;
  return (
    <View style={{ marginHorizontal: 12, paddingTop: 34 }}>
      <View style={{ minHeight: 230, flexDirection: "row", alignItems: "flex-end" }}>
        {shown.map((c, i) => {
          const tower = towerOf(c, i, plate, newest);
          const bare = c.liftedText?.replace(/[^\d.,]/g, "") ?? "\u2013";
          return (
            <Pressable
              key={c.id}
              disabled={c.state === "next"}
              accessibilityRole={c.state === "next" ? "text" : "button"}
              accessibilityLabel={`${c.fullName}, ${c.day}, ${c.liftedText ?? "weights not known"}, ${c.word}`}
              onPress={() => onOpen(c.id)}
              style={{ width: share(1), paddingHorizontal: "1.4%" }}
            >
              {/* A number may be a little wider than its tower. */}
              <View style={{ marginHorizontal: -8, marginBottom: 5, alignItems: "center" }}>
                <Words size={bare.length > 5 ? 13 : 15} strong color={palette.ink} numberOfLines={1} maxFontSizeMultiplier={1}>
                  {bare}
                </Words>
              </View>
              {tower.plates.map(({ n, off }) => (
                <View
                  key={n}
                  style={[
                    { height: 8.4, marginBottom: 2.2, borderRadius: 4, transform: [{ translateX: off * 0.42 }] },
                    c.state === "next" ? { borderWidth: 2, borderColor: palette.next } : { backgroundColor: paint(palette, tower.paint), opacity: tower.known ? 1 : 0.45 },
                  ]}
                />
              ))}
            </Pressable>
          );
        })}
        <View pointerEvents="none" style={{ position: "absolute", top: 0, bottom: 0, left: share(past), width: 2, backgroundColor: palette.hot }} />
      </View>
      <View pointerEvents="none" style={{ position: "absolute", top: 8, left: share(past), width: 80, marginLeft: -40 }}>
        <Words size={15} strong color={palette.ink} style={{ textAlign: "center" }} maxFontSizeMultiplier={1}>
          Today
        </Words>
      </View>
    </View>
  );
}

/** The day of the month under each tower. */
export function TowerDays({ columns }: { columns: readonly Column[] }) {
  const palette = usePalette();
  const { shown, places } = split(columns, 7);
  const newest = shown.filter((c) => c.state !== "next").at(-1)?.id;
  return (
    <View style={{ marginHorizontal: 12, paddingTop: 8, flexDirection: "row" }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {shown.map((c) => (
        <Words key={c.id} size={16} strong={c.id === newest} color={palette.on} maxFontSizeMultiplier={1} style={{ width: `${100 / places}%`, textAlign: "center" }}>
          {/\d+/.exec(c.day)?.[0] ?? ""}
        </Words>
      ))}
    </View>
  );
}

/** One workout. Every mountain is a set, from the first to the last. */
export function OneWorkout({ sets, state, value, cloud }: { sets: DrawnSet[]; state: DrawnState; value: string | null; cloud: Weather | null }) {
  const palette = usePalette();
  const { width, height } = useWindowDimensions();
  const drawing = oneDrawing(sets, state, width >= WIDE);
  const { left, up } = drawing.top;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={sets.length ? `${sets.length} sets as mountains, from the first to the last. The highest is ${value}.` : "A plain hill, because the sets of this workout are not known here."}
      style={{ marginTop: 24, height: clamp(240, height * 0.38, 420) }}
    >
      <Picture of={drawing} />
      {value && sets.length > 0 ? (
        <View style={{ position: "absolute", bottom: `${up * 100}%`, left: clamp(56, left * width, width - 56) - 70, width: 140, paddingBottom: 4 }}>
          <Words strong color={palette.ink} style={{ textAlign: "center" }} numberOfLines={1}>
            {value}
          </Words>
        </View>
      ) : null}
      {/* The cloud keeps away from the highest mountain, so its weight can be read. */}
      {cloud ? <Cloud {...cloud} side={left > 0.5 ? "left" : "right"} /> : null}
    </View>
  );
}

function Cloud({ kind, lines, side }: Weather & { side: "left" | "right" }) {
  return (
    <View pointerEvents="none" style={{ position: "absolute", top: 8, [side]: 8, width: 170, height: 154 }}>
      <Picture of={cloudDrawing(kind)} />
      <View style={{ position: "absolute", top: 37, left: 0, right: 0 }}>
        {lines.map((line) => (
          <Words key={line} size={12} strong color="#081038" maxFontSizeMultiplier={1} style={{ textAlign: "center", lineHeight: 15 }}>
            {line}
          </Words>
        ))}
      </View>
    </View>
  );
}

/** Hevy and Garmin as two mountains, with the cable car between them once both are connected. */
export function CableCar({ hevy, garmin }: { hevy: boolean; garmin: boolean }) {
  const { width } = useWindowDimensions();
  const drawing = cableDrawing(hevy, garmin, width >= WIDE);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={hevy && garmin ? "Hevy and Garmin are connected" : `Hevy is ${hevy ? "" : "not "}connected, Garmin is ${garmin ? "" : "not "}connected`}
      style={{ height: (width * drawing.box[1]) / drawing.box[0], overflow: "hidden" }}
    >
      <Picture of={drawing} />
    </View>
  );
}

/** The exercises as a chain, the heaviest first. A yellow one has no name on Garmin. */
export function Peaks({ peaks }: { peaks: readonly ExercisePeak[] }) {
  const { width, height } = useWindowDimensions();
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="The best set of the exercises you do most often" style={{ height: clamp(180, height * 0.27, 260), overflow: "hidden" }}>
      <Picture of={peaksDrawing(peaks, width >= WIDE)} />
    </View>
  );
}

/** The heart rate of a workout, from its first minute to its last. */
export function HeartLine({ samples }: { samples: readonly number[] }) {
  const palette = usePalette();
  const { width: screen } = useWindowDimensions();
  const [w, h] = [Math.max(200, screen - 48), 150];
  const [low, high] = [Math.min(...samples), Math.max(...samples)];
  const step = Math.max(1, Math.floor(samples.length / 300));
  const points = samples.filter((_, i) => i % step === 0 || i === samples.length - 1);
  const line = points.map((v, i) => `${((i / Math.max(1, points.length - 1)) * w).toFixed(1)},${(h - 8 - ((v - low) / (high - low || 1)) * (h - 16)).toFixed(1)}`).join("L");
  const average = Math.round(samples.reduce((a, b) => a + b, 0) / samples.length);
  return (
    <View accessible accessibilityLabel={`Heart rate from ${low} to ${high} beats a minute, ${average} on average`}>
      <Svg width={w} height={h}>
        <Path d={`M0,${h}L${line}L${w},${h}Z`} fill={palette["floor-2"]} />
        <Path d={`M${line}`} fill="none" stroke={palette.on} strokeWidth={2.5} strokeLinejoin="round" />
      </Svg>
      <Words color={palette.on} style={{ marginTop: 10 }}>
        {`Lowest ${low}, average ${average}, highest ${high} beats a minute`}
      </Words>
    </View>
  );
}
