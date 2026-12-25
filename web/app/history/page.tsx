import { redirect } from "next/navigation";

/** The list of synced workouts is part of the page with all workouts (#919). Old links still work. */
export default function HistoryPage() {
  redirect("/workouts");
}
