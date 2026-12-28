import type { Metadata } from "next";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { TryOut } from "@/components/try-out";
import { demoMode } from "@/lib/demo";
import { directGarminLogin } from "@/lib/direct-login-flag";
import { tryApp, tryOffered } from "@/lib/try-out";

export const generateMetadata = (): Metadata => ({
  title: "Try hevy2garmin",
  description: "Sign in to Hevy and Garmin and send one of your workouts",
  ...(tryOffered() ? {} : { robots: { index: false, follow: false } }),
});

/**
 * The page of the demo site where a visitor sends one of their own workouts (#910). It is stored like
 * every other page of the demo, because everything about the visitor comes later from /api/try/me.
 * Without the app's credentials from Hevy, and on a copy that belongs to one person, it is not there.
 */
export default async function TryPage() {
  if (!demoMode()) await connection();
  if (!tryApp()) notFound();
  return <TryOut directLogin={directGarminLogin()} />;
}
