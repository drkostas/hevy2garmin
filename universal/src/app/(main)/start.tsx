import { useIsFocused, useRouter, type Href } from "expo-router";
import { View } from "react-native";
import { split, type Column } from "../../../../web/lib/look/drawings";
import { useScreen, type StartData } from "../../lib/api";
import { Chain } from "../../look/pictures";
import { usePalette } from "../../look/palette";
import { EDGE, OldAnswer, Row, Scene, Waiting } from "../../look/scene";
import { SyncNow } from "../../look/sync-now";
import { Way } from "../../look/way";

/** The workouts as a chain of mountains, the same ones in words, and how each of them gets to Garmin. */
export default function StartScreen() {
  const reading = useScreen<StartData>("start");
  const router = useRouter();
  const palette = usePalette();
  const focused = useIsFocused();
  const { data, error } = reading;
  if (!data) return <Waiting name="Your workouts" reading={reading} />;

  const { shown } = split(data.columns, 6);
  const ahead = shown.filter((c) => c.state === "next").slice(0, 2).reverse();
  const done = shown.filter((c) => c.state !== "next").reverse();
  const row = (c: Column) => (
    <Row
      key={c.id}
      name={c.name}
      under={`${c.day}, ${c.word}`}
      value={c.value}
      mark={c.state === "waits" || c.state === "failed" ? c.state : undefined}
      hot={c.id === data.newest}
      onPress={c.state === "next" ? undefined : () => router.push(`/workout/${encodeURIComponent(c.id)}` as Href)}
    />
  );
  return (
    <Scene title={data.title} under={data.under} action={<SyncNow sync={data.sync} onSent={reading.again} />} picture={<Chain columns={data.columns} />} foot={(seen) => <Way words={data.way} playing={seen && focused} />} reading={reading}>
      <OldAnswer error={error} />
      <View style={{ paddingHorizontal: EDGE, paddingTop: 12 }}>
        {ahead.map(row)}
        {ahead.length > 0 && done.length > 0 ? <View style={{ height: 2, marginVertical: 6, backgroundColor: palette.hot }} /> : null}
        {done.map(row)}
      </View>
    </Scene>
  );
}
