import { Redirect, type Href } from "expo-router";

/** The app opens on its first screen. */
export default function Index() {
  return <Redirect href={"/start" as Href} />;
}
