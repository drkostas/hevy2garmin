import Constants from "expo-constants";
import { useState } from "react";
import { Linking, View } from "react-native";
import { useScreen, type SettingsData } from "../../lib/api";
import { signOut, useServer } from "../../lib/server";
import { Button } from "../../look/controls";
import { CableCar } from "../../look/pictures";
import { usePalette } from "../../look/palette";
import { EDGE, Facts, OldAnswer, Part, Scene, Waiting } from "../../look/scene";
import { Words } from "../../look/words";

/** What is connected, when the next sync runs, and the way to the website, where things are changed. */
export default function SettingsScreen() {
  const reading = useScreen<SettingsData>("settings");
  const palette = usePalette();
  const { base } = useServer();
  const [wrong, setWrong] = useState<string | null>(null);
  const { data, error } = reading;
  if (!data) return <Waiting name="Settings" reading={reading} />;

  const connected = (name: string) => data.connections.some((c) => c.name === name && c.connected);
  return (
    <Scene title={data.title} under={data.under} picture={<CableCar hevy={connected("Hevy")} garmin={connected("Garmin")} />} reading={reading}>
      <OldAnswer error={error} />
      <View style={{ paddingHorizontal: EDGE, paddingTop: 28 }}>
        <Facts facts={data.connections.map((c) => ({ name: c.name, value: c.connected ? "Connected" : "Not connected" }))} />
      </View>
      <Part title="Your hevy2garmin" under={`${base}, version ${data.version}. Everything but a sync is changed on its website.`}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          <Button link label="Open the website" onPress={() => void Linking.openURL(`${base}/settings`)} />
          <Button quiet label="Sign out" onPress={() => void signOut().then(setWrong)} />
        </View>
        {wrong ? (
          <Words strong color={palette.alarm} style={{ marginTop: 14 }} accessibilityRole="alert">
            {wrong}
          </Words>
        ) : null}
        <Words size={15} color={palette["on-soft"]} style={{ marginTop: 18 }}>
          {`This app is version ${Constants.expoConfig?.version ?? "unknown"}.`}
        </Words>
      </Part>
    </Scene>
  );
}
