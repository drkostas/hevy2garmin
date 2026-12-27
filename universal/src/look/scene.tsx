import { StatusBar } from "expo-status-bar";
import { useRef, useState } from "react";
import { Pressable, RefreshControl, ScrollView, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Fact, Reading } from "../lib/api";
import { changeAddress } from "../lib/server";
import { Button } from "./controls";
import { usePalette } from "./palette";
import { Value, Words } from "./words";

/** The free part at the left and the right of a page. */
export const EDGE = 24;
/** So much of the end of a page has to stand on the screen before it counts as seen. */
const SEEN = 160;

interface SceneProps {
  title: string;
  under?: string;
  /** The one button of the page, under its words. */
  action?: React.ReactNode;
  /** Above the title, such as the way back. */
  before?: React.ReactNode;
  picture?: React.ReactNode;
  children?: React.ReactNode;
  /** The end of the page. It hears whether it stands on the screen, so it can rest while it does not. */
  foot?: (seen: boolean) => React.ReactNode;
  reading?: Pick<Reading<unknown>, "asking" | "again" | "data">;
}

/** The frame of every screen: the sky with its title and picture, and the floor under it. */
export function Scene({ title, under, action, before, picture, children, foot, reading }: SceneProps) {
  const palette = usePalette();
  const { top } = useSafeAreaInsets();
  const [seen, setSeen] = useState(false);
  const place = useRef({ scrolled: 0, screen: 0, from: Infinity, to: 0 });
  const look = (now: Partial<typeof place.current>) => {
    Object.assign(place.current, now);
    const { scrolled, screen, from, to } = place.current;
    setSeen(scrolled + screen > from + SEEN && scrolled < to - SEEN);
  };
  return (
    <View style={{ flex: 1, backgroundColor: palette.floor }}>
      <StatusBar style={palette.ink === "#081038" ? "dark" : "light"} />
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        {...(foot && {
          scrollEventThrottle: 100,
          onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => look({ scrolled: e.nativeEvent.contentOffset.y }),
          onLayout: (e: LayoutChangeEvent) => look({ screen: e.nativeEvent.layout.height }),
        })}
        refreshControl={
          reading ? <RefreshControl refreshing={reading.asking && reading.data !== null} onRefresh={reading.again} tintColor={palette.ink} colors={[palette.m1]} progressViewOffset={top} /> : undefined
        }
      >
        {/* On an iPhone a pull shows what is above the page, and that is sky too. */}
        <View style={{ position: "absolute", top: -900, left: 0, right: 0, height: 900, backgroundColor: palette.sky }} />
        <View style={{ backgroundColor: palette.sky, paddingTop: top + 22 }}>
          {before}
          <View style={{ paddingHorizontal: EDGE, paddingBottom: 26 }}>
            <Words size={30} strong color={palette.ink} accessibilityRole="header">
              {title}
            </Words>
            {under ? (
              <Words color={palette.ink} style={{ marginTop: 8 }}>
                {under}
              </Words>
            ) : null}
            {action ? <View style={{ marginTop: 18 }}>{action}</View> : null}
          </View>
          {picture}
        </View>
        <View style={{ flex: 1, paddingBottom: foot ? 0 : 40 }}>{children}</View>
        {foot ? (
          <View style={{ paddingBottom: 40 }} onLayout={({ nativeEvent: { layout } }) => look({ from: layout.y, to: layout.y + layout.height })}>
            {foot(seen)}
          </View>
        ) : null}
      </ScrollView>
      {/* The clock and the battery stay readable when the page moves under them. */}
      <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, height: top, backgroundColor: palette.sky }} />
    </View>
  );
}

/** A part of the floor with its own heading. */
export function Part({ title, under, children }: { title: string; under?: string; children?: React.ReactNode }) {
  const palette = usePalette();
  return (
    <View style={{ paddingHorizontal: EDGE, paddingTop: 48 }}>
      <Words size={24} strong color={palette.on} accessibilityRole="header">
        {title}
      </Words>
      {under ? (
        <Words color={palette["on-soft"]} style={{ marginTop: 6 }}>
          {under}
        </Words>
      ) : null}
      <View style={{ marginTop: 12 }}>{children}</View>
    </View>
  );
}

/** A few numbers, each beside its name. */
export function Facts({ facts }: { facts: readonly Fact[] }) {
  const palette = usePalette();
  return (
    <View>
      {facts.map((f) => (
        <View key={f.name} accessible style={{ flexDirection: "row", justifyContent: "space-between", gap: 16, paddingVertical: 6 }}>
          <Words color={palette.on}>{f.name}</Words>
          <Value text={f.value} color={palette.on} />
        </View>
      ))}
    </View>
  );
}

/** A name with a line under it and a number at the end. A press opens it when it can be opened. */
export function Row({ name, under, value, mark, hot, first, onPress }: { name: string; under?: string; value?: string | null; mark?: "waits" | "failed"; hot?: boolean; first?: boolean; onPress?: () => void }) {
  const palette = usePalette();
  const underColour = mark === "failed" ? palette.alarm : mark === "waits" ? palette.hot : palette.on;
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 16,
        minHeight: 56,
        paddingVertical: 7,
        opacity: pressed ? 0.6 : 1,
        borderTopWidth: first === false ? 1.5 : 0,
        borderTopColor: palette.line,
      })}
    >
      <View style={{ flex: 1 }}>
        <Words size={18} strong color={palette.on} numberOfLines={1}>
          {name}
        </Words>
        {under ? (
          <Words size={15} strong={mark !== undefined} color={underColour} numberOfLines={2}>
            {under}
          </Words>
        ) : null}
      </View>
      {value ? <Value text={value} size={24} color={hot ? palette.hot : palette.on} /> : null}
    </Pressable>
  );
}

/** While the first answer is on its way, and when none came. */
export function Waiting({ name, reading, before }: { name: string; reading: Reading<unknown>; before?: React.ReactNode }) {
  return reading.error ? (
    <Scene
      title={reading.missing ? "This is not here" : "No answer from your server"}
      under={`${reading.error} Pull down to ask again.`}
      action={reading.missing ? null : <Button sky quiet label="Change the address" onPress={changeAddress} />}
      reading={{ ...reading, data: true }}
      before={before}
    />
  ) : (
    <Scene title={name} under="Asking your server." before={before} />
  );
}

/** What stands on the screen is an answer from before, because the newest question got none. */
export function OldAnswer({ error }: { error: string | null }) {
  const palette = usePalette();
  if (!error) return null;
  return (
    <Words color={palette.hot} style={{ paddingHorizontal: EDGE, paddingTop: 20 }} accessibilityRole="alert">
      {`This is the answer from before. ${error}`}
    </Words>
  );
}
