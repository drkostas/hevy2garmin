import type { MetadataRoute } from "next";
import { withBasePath } from "@/lib/base-path";

/** What a phone reads when somebody puts this website on the home screen. It then opens like an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "hevy2garmin",
    short_name: "hevy2garmin",
    description: "Sync your Hevy workouts to Garmin Connect",
    id: withBasePath("/"),
    start_url: withBasePath("/dashboard"),
    scope: withBasePath("/"),
    display: "standalone",
    background_color: "#0b1240",
    theme_color: "#35b0f5",
    icons: [
      { src: withBasePath("/icons/icon-192.png"), sizes: "192x192", type: "image/png" },
      { src: withBasePath("/icons/icon-512.png"), sizes: "512x512", type: "image/png" },
      { src: withBasePath("/icons/maskable-512.png"), sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
