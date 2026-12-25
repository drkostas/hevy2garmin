import { useColorScheme } from "react-native";
import { DAY, NIGHT, type Palette } from "./colours";

/** The colours for now. The phone's own setting decides between day and night. */
export function usePalette(): Palette {
  return useColorScheme() === "dark" ? NIGHT : DAY;
}
