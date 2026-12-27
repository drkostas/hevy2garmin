import { Linking, Pressable, View } from "react-native";
import { API_BASE, useScreen, type SettingsData } from "../../lib/api";
import { CableCar } from "../../look/pictures";
import { usePalette } from "../../look/palette";
import { EDGE, Facts, OldAnswer, Part, Scene, Waiting } from "../../look/scene";
import { Words } from "../../look/words";

/** What is connected, when the next sync runs, and the way to the website, where things are changed. */
export default function SettingsScreen() {
  const reading = useScreen<SettingsData>("settings");
  const palette = usePalette();
  const { data, error } = reading;
  if (!data) return <Waiting name="Settings" reading={reading} />;

  const connected = (name: string) => data.connections.some((c) => c.name === name && c.connected);
  return (
    <Scene title={data.title} under={data.under} picture={<CableCar hevy={connected("Hevy")} garmin={connected("Garmin")} />} reading={reading}>
      <OldAnswer error={error} />
      <View style={{ paddingHorizontal: EDGE, paddingTop: 28 }}>
        <Facts facts={data.connections.map((c) => ({ name: c.name, value: c.connected ? "Connected" : "Not connected" }))} />
      </View>
      <Part title="Your server" under={`${API_BASE}, version ${data.version}. Everything that changes something is on its website.`}>
        <Pressable
          accessibilityRole="link"
          onPress={() => void Linking.openURL(`${API_BASE}/settings`)}
          style={({ pressed }) => ({ alignSelf: "flex-start", minHeight: 48, justifyContent: "center", borderRadius: 10, paddingHorizontal: 20, backgroundColor: palette.on, opacity: pressed ? 0.7 : 1 })}
        >
          <Words strong color={palette.floor}>
            Open the website
          </Words>
        </Pressable>
      </Part>
    </Scene>
  );
}
