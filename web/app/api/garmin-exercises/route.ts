import { GARMIN_EXERCISES } from "@/lib/garmin-exercises";

/** The names for the search field (components/garmin-picker.tsx). Made once, when the website is built. */
export const dynamic = "force-static";

export const GET = () => Response.json(GARMIN_EXERCISES);
