import { Tabs } from "expo-router";
import { View } from "react-native";
import { usePalette } from "../../look/palette";
import { Words } from "../../look/words";

/** The words of the website's menu. Routines are only there, because the app changes nothing. */
const SCREENS = { start: "Start", workouts: "Workouts", exercises: "Exercises", settings: "Settings" };

function Label({ name, focused }: { name: string; focused: boolean }) {
  const palette = usePalette();
  return (
    <View style={{ alignItems: "center", paddingTop: 8 }}>
      <View style={{ height: 3, width: 26, marginBottom: 6, backgroundColor: focused ? palette.hot : "transparent" }} />
      <Words size={15} strong={focused} color={palette.on} maxFontSizeMultiplier={1.15} numberOfLines={1}>
        {name}
      </Words>
    </View>
  );
}

export default function MainLayout() {
  const palette = usePalette();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarIconStyle: { display: "none" },
        tabBarStyle: { backgroundColor: palette.floor, borderTopColor: palette.line, borderTopWidth: 1.5, elevation: 0 },
        sceneStyle: { backgroundColor: palette.floor },
      }}
    >
      {Object.entries(SCREENS).map(([route, name]) => (
        <Tabs.Screen key={route} name={route} options={{ title: name, tabBarLabel: ({ focused }) => <Label name={name} focused={focused} /> }} />
      ))}
    </Tabs>
  );
}
