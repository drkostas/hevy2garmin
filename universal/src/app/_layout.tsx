import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useServer } from "../lib/server";
import { usePalette } from "../look/palette";
import { PLAIN, STRONG } from "../look/words";

export default function RootLayout() {
  const palette = usePalette();
  const { open } = useServer();
  const [ready, failed] = useFonts({
    [PLAIN]: require("../../assets/fonts/Archivo-450.ttf"),
    [STRONG]: require("../../assets/fonts/Archivo-650.ttf"),
  });
  // Without its letters the app still says everything, in the letters of the phone.
  if (!ready && !failed) return null;
  return (
    <SafeAreaProvider>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: palette.floor } }}>
        <Stack.Protected guard={open} redirectTo="connect">
          <Stack.Screen name="index" />
          <Stack.Screen name="(main)" />
          <Stack.Screen name="workout/[id]" />
        </Stack.Protected>
        <Stack.Protected guard={!open} redirectTo="(main)">
          <Stack.Screen name="connect" />
        </Stack.Protected>
      </Stack>
    </SafeAreaProvider>
  );
}
