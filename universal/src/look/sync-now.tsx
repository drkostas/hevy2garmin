import { useRef, useState } from "react";
import { Linking, Modal, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { errorText, loopPercent, sendAll, type LoopState } from "../../../web/lib/sync-loop";
import type { StartData } from "../lib/api";
import { ask, useServer } from "../lib/server";
import { Button } from "./controls";
import { usePalette } from "./palette";
import { EDGE } from "./scene";
import { Words } from "./words";

/**
 * The website's "Sync now" (web/components/sync-now.tsx). A sync writes to Garmin, so the button opens a
 * box that says what will happen, and the box holds the button that starts it.
 */
export function SyncNow({ sync, onSent }: { sync: StartData["sync"]; onSent: () => void }) {
  const palette = usePalette();
  const { base } = useServer();
  const { bottom } = useSafeAreaInsets();
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loop, setLoop] = useState<LoopState | null>(null);
  const stop = useRef(false);

  if (!sync.connected) return <Button sky link label="Connect Hevy and Garmin" onPress={() => void Linking.openURL(`${base}/setup`)} />;

  const send = async () => {
    stop.current = false;
    setBusy(true);
    const { synced } = await sendAll({ post: ask, show: setLoop, stopped: () => stop.current });
    setBusy(false);
    if (synced > 0) onSent();
  };
  const close = () => {
    if (busy) return;
    setShown(false);
    setLoop(null);
  };

  return (
    <>
      <Button sky label="Sync now" onPress={() => setShown(true)} />
      <Modal visible={shown} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
        <View style={{ flex: 1, justifyContent: "flex-end" }}>
          <Pressable accessibilityLabel="Close" onPress={close} style={{ flex: 1 }} />
          <ScrollView
            style={{ flexGrow: 0, maxHeight: "86%", backgroundColor: palette["floor-2"], borderTopLeftRadius: 14, borderTopRightRadius: 14 }}
            contentContainerStyle={{ paddingHorizontal: EDGE, paddingTop: 28, paddingBottom: 28 + bottom, gap: 18 }}
          >
            <Words size={24} strong color={palette.on} accessibilityRole="header">
              Send your workouts to Garmin
            </Words>
            <Words color={palette["on-soft"]}>
              {`${sync.waiting === 0 ? "hevy2garmin asks Hevy for new workouts." : sync.waiting === 1 ? "One workout waits in Hevy." : `${sync.waiting} workouts wait in Hevy.`} Each one is compared with what Garmin has before it goes, so none arrives twice.`}
            </Words>
            {loop ? (
              <View accessibilityLiveRegion="polite" style={{ gap: 10 }}>
                <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: loopPercent(loop) }} style={{ height: 12, borderRadius: 6, overflow: "hidden", backgroundColor: palette.line }}>
                  <View style={{ height: 12, width: `${loopPercent(loop)}%`, backgroundColor: palette.hot }} />
                </View>
                <Words color={palette.on}>
                  {`${loop.synced} sent${loop.skipped > 0 ? `, ${loop.skipped} left out` : ""}, ${loop.remaining} still wait.${loop.currentTitle ? ` The last one was ${loop.currentTitle}.` : ""}`}
                </Words>
                {loop.done && loop.message ? (
                  <Words strong color={loop.errorKind ? palette.alarm : palette.on} accessibilityRole={loop.errorKind ? "alert" : undefined}>
                    {loop.errorKind ? errorText(loop.errorKind, loop.message) : loop.message}
                  </Words>
                ) : null}
              </View>
            ) : null}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
              {busy ? <Button label="Stop after this one" onPress={() => (stop.current = true)} /> : <Button label="Send all that wait" onPress={() => void send()} />}
              <Button quiet label="Close" disabled={busy} onPress={close} />
            </View>
          </ScrollView>
        </View>
      </Modal>
    </>
  );
}
