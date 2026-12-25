import { Text, type TextProps } from "react-native";

/** Archivo in the two weights that the app uses. */
export const PLAIN = "Archivo-450";
export const STRONG = "Archivo-650";

interface Props extends TextProps {
  size?: number;
  strong?: boolean;
  color: string;
}

/** Words on a page. Numbers get digits of one width, so they stand under each other. */
export function Words({ size = 17, strong = false, color, style, ...rest }: Props) {
  return (
    <Text
      maxFontSizeMultiplier={1.5}
      {...rest}
      style={[
        {
          color,
          fontFamily: strong ? STRONG : PLAIN,
          fontSize: size,
          lineHeight: Math.round(size * (size > 22 ? 1.12 : 1.4)),
          letterSpacing: size > 22 ? -0.03 * size : 0,
          fontVariant: ["tabular-nums"],
        },
        style,
      ]}
    />
  );
}

/** "82.5 kg" with a small unit. */
export function Value({ text, ...rest }: Omit<Props, "children"> & { text: string }) {
  const [, n, unit] = /^([\d.,]+)\s*(.*)$/.exec(text) ?? [null, text, ""];
  return (
    <Words strong {...rest}>
      {n}
      {unit ? (
        <Words size={(rest.size ?? 17) * (rest.size && rest.size > 20 ? 0.55 : 0.85)} color={rest.color} style={{ letterSpacing: 0 }}>
          {` ${unit}`}
        </Words>
      ) : null}
    </Words>
  );
}
