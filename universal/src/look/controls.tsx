import type { ComponentProps } from "react";
import { Pressable, TextInput, View } from "react-native";
import { usePalette } from "./palette";
import { PLAIN, Words } from "./words";

interface ButtonProps {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** It leaves the app for a website. */
  link?: boolean;
  /** On the sky at the top of a page. Without it the button stands on the floor. */
  sky?: boolean;
  /** An outline, for what somebody presses less often. */
  quiet?: boolean;
}

/** The website's button. */
export function Button({ label, onPress, disabled = false, link = false, sky = false, quiet = false }: ButtonProps) {
  const palette = usePalette();
  const [front, back] = sky ? [palette.ink, palette.sky] : [palette.on, palette.floor];
  return (
    <Pressable
      accessibilityRole={link ? "link" : "button"}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        alignSelf: "flex-start",
        minHeight: 48,
        justifyContent: "center",
        borderRadius: 10,
        borderWidth: 2,
        borderColor: front,
        paddingHorizontal: 20,
        paddingVertical: 8,
        backgroundColor: quiet ? "transparent" : front,
        opacity: disabled ? 0.55 : pressed ? 0.7 : 1,
      })}
    >
      <Words strong color={quiet ? front : back} style={{ textAlign: "center" }}>
        {label}
      </Words>
    </Pressable>
  );
}

/** A field on the floor with its name above it. */
export function Field({ label, ...rest }: ComponentProps<typeof TextInput> & { label: string }) {
  const palette = usePalette();
  return (
    <View>
      <Words color={palette.on} style={{ marginBottom: 6 }}>
        {label}
      </Words>
      <TextInput
        accessibilityLabel={label}
        autoCapitalize="none"
        autoCorrect={false}
        maxFontSizeMultiplier={1.5}
        placeholderTextColor={palette["on-soft"]}
        selectionColor={palette.hot}
        cursorColor={palette.hot}
        {...rest}
        style={{ minHeight: 50, borderRadius: 10, borderWidth: 2, borderColor: palette.line, backgroundColor: palette["floor-2"], paddingHorizontal: 14, paddingVertical: 8, fontFamily: PLAIN, fontSize: 17, color: palette.on }}
      />
    </View>
  );
}
