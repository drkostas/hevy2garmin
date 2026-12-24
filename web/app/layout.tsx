import type { Metadata, Viewport } from "next";
import { NavBar } from "@/components/nav-bar";
import { authEnabled } from "@/lib/auth";
import { withBasePath } from "@/lib/base-path";
import { clientErrorScript } from "@/lib/visit-counter";
import "./globals.css";

export const metadata: Metadata = {
  title: "hevy2garmin",
  description: "Sync your Hevy workouts to Garmin Connect",
};

/**
 * The public demo's pages are stored at build time, and their sample dates count back from that
 * moment. Six hours, the time the CDN keeps them (next.config.ts), lets them be built again so the
 * dates follow the calendar between two deploys (#871). Off the demo every page with data calls
 * connection() and is built for each request, so this changes nothing there. Next.js reads the number
 * from the source, so it has to be written out.
 */
export const revalidate = 21600;

export const viewport: Viewport = {
  themeColor: "#0A1720",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        {/* Optional error reports: forwarded only when a collector is configured. */}
        <script dangerouslySetInnerHTML={{ __html: clientErrorScript(withBasePath("/api/client-error")) }} />
      </head>
      <body className="bg-base text-text min-h-screen antialiased">
        <NavBar authEnabled={authEnabled()} />
        <div className="pb-20 md:pb-0">{children}</div>
      </body>
    </html>
  );
}
