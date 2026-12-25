import { View } from "react-native";
import { useScreen, type ExercisesData } from "../../lib/api";
import { Peaks } from "../../look/pictures";
import { usePalette } from "../../look/palette";
import { EDGE, OldAnswer, Part, Row, Scene, Waiting } from "../../look/scene";
import { Words } from "../../look/words";

/** The best set of each exercise, and the name that Garmin gives to it. */
export default function ExercisesScreen() {
  const reading = useScreen<ExercisesData>("exercises");
  const palette = usePalette();
  const { data, error } = reading;
  if (!data) return <Waiting name="Your exercises" reading={reading} />;

  return (
    <Scene title={data.title} under={data.under} picture={data.peaks.length > 0 ? <Peaks peaks={data.peaks} /> : null} reading={reading}>
      <OldAnswer error={error} />
      <View style={{ paddingHorizontal: EDGE, paddingTop: 12 }}>
        {data.peaks.map((p) => (
          <Row key={p.name} name={p.name} under={p.garmin ?? "no name on Garmin"} mark={p.garmin ? undefined : "waits"} value={p.value} />
        ))}
      </View>
      <Part title="The names you chose" under={data.own.length === 0 ? "You chose none yet, so every exercise has the name that comes with hevy2garmin." : undefined}>
        {data.own.map((m, i) => (
          <Row key={m.name} first={i === 0} name={m.name} under={m.value} />
        ))}
        <Words color={palette["on-soft"]} style={{ marginTop: 14 }}>
          {`${data.builtin.toLocaleString("en-US")} names come with hevy2garmin. You can choose another one on the website.`}
        </Words>
      </Part>
    </Scene>
  );
}
