import type { Metadata } from "next";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { TryPlan } from "@/components/try-plan";
import { demoMode } from "@/lib/demo";
import { tryApp, tryOffered } from "@/lib/try-out";

export const generateMetadata = (): Metadata => ({
  title: "A gym plan from your workouts",
  description: "Sign in to Hevy and get a gym plan from what you did",
  ...(tryOffered() ? {} : { robots: { index: false, follow: false } }),
});

/** The gym plan of a visitor of the demo site. It is stored like the page before it, and is there exactly when that one is. */
export default async function TryPlanPage() {
  if (!demoMode()) await connection();
  if (!tryApp()) notFound();
  return <TryPlan />;
}
