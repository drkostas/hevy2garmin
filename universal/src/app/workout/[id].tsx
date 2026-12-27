import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { Linking, Pressable, View } from "react-native";
import { useScreen, type WorkoutData } from "../../lib/api";
import { useServer } from "../../lib/server";
import { HeartLine, OneWorkout } from "../../look/pictures";
import { usePalette } from "../../look/palette";
import { EDGE, Facts, OldAnswer, Part, Scene, Waiting } from "../../look/scene";
import { Words } from "../../look/words";

function Back() {
  const router = useRouter();
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => (router.canGoBack() ? router.back() : router.replace("/workouts" as Href))}
      style={{ alignSelf: "flex-start", marginTop: -10, marginBottom: 6, minHeight: 48, justifyContent: "center", paddingHorizontal: EDGE }}
    >
      <Words color={palette.ink} style={{ textDecorationLine: "underline" }}>
        Back
      </Words>
    </Pressable>
  );
}

/** One workout, a mountain for each set. */
export default function WorkoutScreen() {
  const { id = "" } = useLocalSearchParams<{ id: string }>();
  const reading = useScreen<WorkoutData>(`workout?id=${encodeURIComponent(id)}`);
  const palette = usePalette();
  const { base } = useServer();
  const { data, error } = reading;
  if (!data) return <Waiting name="Workout" reading={reading} before={<Back />} />;

  return (
    <Scene title={data.title} under={data.under} before={<Back />} picture={<OneWorkout sets={data.sets} state={data.state} value={data.value} cloud={data.cloud} />} reading={reading}>
      <OldAnswer error={error} />
      {data.problem ? (
        <View style={{ paddingHorizontal: EDGE, paddingTop: 28 }}>
          <Words size={20} strong color={palette.on}>
            {data.problem.sentence}
          </Words>
          {data.problem.wrote ? (
            <Words color={palette["on-soft"]} style={{ marginTop: 8 }}>
              {`The sync wrote: ${data.problem.wrote}`}
            </Words>
          ) : null}
        </View>
      ) : null}
      <View style={{ paddingHorizontal: EDGE, paddingTop: 28 }}>
        <Facts facts={data.facts} />
        {data.sets.length === 0 ? (
          <Words color={palette["on-soft"]} style={{ marginTop: 14 }}>
            The exercises and sets of this workout are not kept, so its mountains cannot be drawn.
          </Words>
        ) : null}
      </View>
      {data.exercises.length > 0 ? (
        <Part title="Exercises">
          {data.exercises.map((e, i) => (
            <View key={i} style={{ paddingVertical: 12, borderTopWidth: i > 0 ? 1.5 : 0, borderTopColor: palette.line }}>
              <Words strong color={palette.on}>
                {e.title}
              </Words>
              <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 22, rowGap: 2, marginTop: 3 }}>
                {e.sets.map((s, j) => (
                  <Words key={j} color={s.warmup ? palette["on-soft"] : palette.on}>
                    {s.warmup ? `${s.text} to warm up` : s.text}
                  </Words>
                ))}
              </View>
            </View>
          ))}
        </Part>
      ) : null}
      {data.heart ? (
        <Part title="Heart rate">
          <HeartLine samples={data.heart} />
        </Part>
      ) : null}
      <Part title="On the website" under="You can send it again, leave it out or take it off Garmin there.">
        <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(`${base}/workouts/${encodeURIComponent(id)}`)} style={{ alignSelf: "flex-start", minHeight: 48, justifyContent: "center" }}>
          <Words color={palette.on} style={{ textDecorationLine: "underline" }}>
            Open this workout on the website
          </Words>
        </Pressable>
      </Part>
    </Scene>
  );
}
