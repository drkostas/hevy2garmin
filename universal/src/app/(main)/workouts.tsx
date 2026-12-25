import { useRouter, type Href } from "expo-router";
import { View } from "react-native";
import { useScreen, type WorkoutsData } from "../../lib/api";
import { TowerDays, Towers } from "../../look/pictures";
import { EDGE, Facts, OldAnswer, Part, Row, Scene, Waiting } from "../../look/scene";

/** What was lifted, as towers of plates, and every workout under it. */
export default function WorkoutsScreen() {
  const reading = useScreen<WorkoutsData>("workouts");
  const router = useRouter();
  const { data, error } = reading;
  if (!data) return <Waiting name="What you lifted" reading={reading} />;

  const open = (id: string) => router.push(`/workout/${encodeURIComponent(id)}` as Href);
  return (
    <Scene title={data.title} under={data.under} picture={data.columns.length > 0 ? <Towers columns={data.columns} plate={data.plate} onOpen={open} /> : null} reading={reading}>
      {data.columns.length > 0 ? <TowerDays columns={data.columns} /> : null}
      <OldAnswer error={error} />
      <View style={{ paddingHorizontal: EDGE, paddingTop: 36 }}>
        <Facts facts={data.facts} />
      </View>
      <Part title="All workouts" under={data.listUnder}>
        {data.list.map((w, i) => (
          <Row
            key={w.id}
            first={i === 0}
            name={w.name}
            under={`${w.day}, ${w.word}`}
            value={w.value}
            mark={w.state === "waits" || w.state === "failed" ? w.state : undefined}
            onPress={() => open(w.id)}
          />
        ))}
      </Part>
    </Scene>
  );
}
