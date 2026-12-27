/**
 * How a workout gets from Hevy to Garmin, as a picture that moves. web/lib/look/way-picture.ts says
 * what stands in it and web/lib/look/way.ts when each part moves, and the website draws the same.
 *
 * What stands still is one drawing, and each part that moves is a small one of its own. So a phone
 * only moves finished pictures, and draws none of them again while the round goes on.
 */
import { memo, useMemo } from "react";
import { StyleSheet, useWindowDimensions, View, type ViewStyle } from "react-native";
import Animated, { cubicBezier, useReducedMotion, type CSSAnimationKeyframes } from "react-native-reanimated";
import Svg, { Path, Text as Letters } from "react-native-svg";
import { changes, MOVES, SECONDS, WAVE, type Frame } from "../../../web/lib/look/way";
import { cap, HIGH, PARTS, PLACES, STANDS, STANDS_STILL, WAY_LABEL, WIDE, type Drawn, type Part, type WayPaint, type WayWords } from "../../../web/lib/look/way-picture";
import { DAY, type Palette } from "./colours";
import { usePalette } from "./palette";
import { EDGE } from "./scene";
import { PLAIN, STRONG, Words } from "./words";

type Box = readonly [number, number, number, number];
const ALL: Box = [0, 0, WIDE, HIGH];
/** A line on the edge of a part is wider than the part, so its drawing has a free edge. */
const FREE = 4;
/** From here on the whole picture and the words of every step have room. */
const ROOM = 1024;

const paint = (palette: Palette, p: WayPaint | "hill"): string =>
  p === "hill" ? (palette.ink === DAY.ink ? palette.sky : palette.floor) : p.startsWith("#") ? p : palette[p as keyof Palette];

/** The shapes of one part, as large as `k` says. */
const Shapes = memo(function Shapes({ of, box: [x, y, w, h], k }: { of: readonly Drawn[]; box: Box; k: number }) {
  const palette = usePalette();
  return (
    <Svg
      width={(w + 2 * FREE) * k}
      height={(h + 2 * FREE) * k}
      viewBox={`${x - FREE} ${y - FREE} ${w + 2 * FREE} ${h + 2 * FREE}`}
      style={{ position: "absolute", left: -FREE * k, top: -FREE * k }}
    >
      {of.map((s, i) =>
        "d" in s ? (
          <Path
            key={i}
            d={s.d}
            fill={s.fill ? paint(palette, s.fill) : "none"}
            opacity={s.see ?? 1}
            {...(s.stroke && { stroke: paint(palette, s.stroke), strokeWidth: s.width })}
            {...(s.round && { strokeLinecap: "round" as const, strokeLinejoin: "round" as const })}
          />
        ) : (
          <Letters key={i} x={s.x} y={s.y} fontSize={s.size} fontFamily={s.weight ? STRONG : PLAIN} textAnchor={s.anchor ?? "start"} fill={paint(palette, s.fill)}>
            {s.words}
          </Letters>
        ),
      )}
    </Svg>
  );
});

/** The style of a part that moves. `k` is the size of the picture, and `middle` the middle of the screen. */
function useMove(name: string, playing: boolean, k = 1, middle = 0) {
  const style = useMemo(() => {
    const move = MOVES[name]!;
    const { place, size, see, camera } = changes(move);
    const at = (f: Frame) => ({
      ...(see && { opacity: f.see ?? 1 }),
      ...((camera || place || size) && {
        transform: [
          ...(camera ? [{ translateX: middle - (f.middle ?? 0) * k }] : []),
          ...(place ? [{ translateX: (f.x ?? 0) * k }, { translateY: (f.y ?? 0) * k }] : []),
          ...(size ? [{ scaleX: f.sx ?? 1 }, { scaleY: f.sy ?? 1 }] : []),
        ],
      }),
    });
    const animationName: CSSAnimationKeyframes<Pick<ViewStyle, "opacity" | "transform">> = Object.fromEntries(
      move.frames.map((f) => [`${f.at}%`, { ...at(f), ...(f.wave && { animationTimingFunction: cubicBezier(...WAVE) }) }]),
    );
    return {
      // As it is at the beginning of a round, until the first round begins.
      ...at(move.frames[0]!),
      ...(move.origin && { transformOrigin: move.origin.map((n) => `${n}%`).join(" ") }),
      animationName,
      animationDuration: `${SECONDS}s` as const,
      animationIterationCount: "infinite" as const,
      animationTimingFunction: "linear" as const,
    };
  }, [name, k, middle]);
  return [style, { animationPlayState: playing ? ("running" as const) : ("paused" as const) }];
}

/** A part with what moves inside it. `from` is where the part around it begins. */
function Moving({ part, from, k, playing }: { part: Part; from: readonly [number, number]; k: number; playing: boolean }) {
  const [x, y, w, h] = part.box;
  const move = useMove(part.move, playing, k);
  return (
    <Animated.View style={[{ position: "absolute", left: (x - from[0]) * k, top: (y - from[1]) * k, width: w * k, height: h * k }, move]}>
      {part.shapes.length ? <Shapes of={part.shapes} box={part.box} k={k} /> : null}
      {part.parts?.map((p) => <Moving key={p.move} part={p} from={[x, y]} k={k} playing={playing} />)}
    </Animated.View>
  );
}

/** The height of a drawing on the screen. Rounded down, or a line of sky shows under the mountains. */
const tall = (h: number, k: number) => Math.floor(h * k);

/** The picture while it moves. A narrow screen follows the cable car through it. */
function Stage({ playing }: { playing: boolean }) {
  const { width } = useWindowDimensions();
  const room = width >= ROOM;
  const wide = room ? Math.min(WIDE, width) : Math.min(1190, width * 3.05);
  const k = wide / WIDE;
  const camera = useMove("camera", playing, k, width / 2);
  return (
    <View style={{ height: tall(HIGH, k), overflow: "hidden" }}>
      <Animated.View style={[{ position: "absolute", top: 0, left: room ? (width - wide) / 2 : 0, width: wide, height: HIGH * k }, !room && camera]}>
        <Shapes of={STANDS} box={ALL} k={k} />
        {PARTS.map((p) => <Moving key={p.move} part={p} from={[0, 0]} k={k} playing={playing} />)}
      </Animated.View>
    </View>
  );
}

const flat = (parts: readonly Part[]): Drawn[] => parts.flatMap((p) => (p.moving ? [] : [...p.shapes, ...flat(p.parts ?? [])]));
const STILL: Drawn[] = [...STANDS, ...STANDS_STILL, ...flat(PARTS)];

/** The picture on a phone that asks for less motion: the three places below each other. */
function Still() {
  const palette = usePalette();
  const { width } = useWindowDimensions();
  const room = width >= ROOM;
  const places: readonly Box[] = room ? [ALL] : PLACES;
  return places.map((box) => {
    const wide = Math.min(room ? WIDE : 520, width);
    const k = wide / box[2];
    return (
      <View key={box[0]} style={{ alignSelf: "center", width: wide, height: tall(box[3], k), overflow: "hidden", borderBottomWidth: room ? 0 : 8, borderBottomColor: palette.floor, boxSizing: "content-box" }}>
        <Shapes of={STILL} box={box} k={k} />
      </View>
    );
  });
}

/** The words of one step, with a line that is yellow while the picture shows it. */
function Step({ title, text, i, room, playing }: { title: string; text: string; i: number; room: boolean; playing: boolean }) {
  const palette = usePalette();
  const on = useMove(`step${i + 1}`, playing);
  const yellow = { backgroundColor: palette.hot };
  return (
    <View style={room ? { flex: 1, paddingTop: 20 } : { paddingLeft: 20, paddingVertical: 8 }}>
      <View style={[{ position: "absolute", left: 0, backgroundColor: palette.line }, room ? { top: 0, right: 0, height: 4 } : { top: 8, bottom: 8, width: 4 }]}>
        <Animated.View style={[StyleSheet.absoluteFill, yellow, room && on]} />
      </View>
      <Words size={18} strong color={palette.on}>
        {title}
      </Words>
      <Words size={16} color={palette["on-soft"]}>
        {text}
      </Words>
    </View>
  );
}

/** One step lies over the other, and only the one that the picture shows can be seen. */
function InTurn({ i, wide, playing, children }: { i: number; wide: number; playing: boolean; children: React.ReactNode }) {
  return <Animated.View style={[{ width: wide, marginRight: -wide }, useMove(`words${i + 1}`, playing)]}>{children}</Animated.View>;
}

/** A little mountain in the three states of a workout, for the words that explain the colours. */
function State({ state, text }: WayWords["states"][number]) {
  const palette = usePalette();
  const [front, side] = { waits: [palette.hot, palette["hot-3"]], garmin: [DAY.sky, "#1e8ed2"], failed: [palette["red-2"], palette["red-3"]] }[state];
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <Svg width={48} height={34}>
        <Path d="M0,34L24,0L48,34Z" fill={front} />
        <Path d="M24,0L48,34H28Z" fill={side} />
        {state === "garmin" ? <Path d={cap(24, 0, 8, 11.3)} fill="#ffffff" /> : null}
      </Svg>
      <Words color={palette.on} style={{ flex: 1 }}>
        {text}
      </Words>
    </View>
  );
}

export function Way({ words, playing }: { words: WayWords & { after: string }; playing: boolean }) {
  const palette = usePalette();
  const still = useReducedMotion();
  const { width } = useWindowDimensions();
  const room = width >= ROOM;
  const steps = words.steps.map((s, i) => <Step key={s.title} {...s} i={i} room={room} playing={playing} />);
  return (
    <View style={{ marginTop: 56 }}>
      <View style={{ backgroundColor: palette.sky, paddingTop: 36 }}>
        <Words size={24} strong color={palette.ink} accessibilityRole="header" style={{ paddingHorizontal: EDGE, paddingBottom: 12 }}>
          {words.title}
        </Words>
        <View accessible accessibilityRole="image" accessibilityLabel={WAY_LABEL}>
          {still ? <Still /> : <Stage playing={playing} />}
        </View>
      </View>
      {/* A reader of the screen gets every step, also the ones that do not show now. */}
      <View
        accessible={!still}
        accessibilityLabel={still ? undefined : words.steps.map((s) => `${s.title}. ${s.text}`).join(" ")}
        style={[{ marginHorizontal: EDGE, paddingTop: 20 }, (room || !still) && { flexDirection: "row", alignItems: "flex-start", gap: room ? 28 : 0 }]}
      >
        {room || still ? steps : steps.map((step, i) => <InTurn key={i} i={i} wide={width - 2 * EDGE} playing={playing}>{step}</InTurn>)}
      </View>
      <View style={{ paddingHorizontal: EDGE, paddingTop: 24, gap: 12 }}>
        {words.states.map((s) => <State key={s.state} {...s} />)}
        <Words size={16} color={palette["on-soft"]}>
          {words.after}
        </Words>
      </View>
    </View>
  );
}
