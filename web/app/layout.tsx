import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { NavBar } from "@/components/nav-bar";
import { authEnabled } from "@/lib/auth";
import { withBasePath } from "@/lib/base-path";
import { tryApp } from "@/lib/try-out";
import { clientErrorScript } from "@/lib/visit-counter";
import "./globals.css";

/** Archivo, one file for all weights. It is served from here, so no visitor asks a font service. */
const archivo = localFont({ src: "./fonts/archivo.woff2", variable: "--font-archivo", weight: "100 900", display: "swap" });

export const metadata: Metadata = {
  title: "hevy2garmin",
  description: "Sync your Hevy workouts to Garmin Connect",
  // On the home screen of an iPhone it opens without the bars of the browser.
  appleWebApp: { capable: true, title: "hevy2garmin" },
  icons: { apple: withBasePath("/icons/apple-180.png") },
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
  // The sky of globals.css, so the bar of the phone has the colour of the page.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#35b0f5" },
    { media: "(prefers-color-scheme: dark)", color: "#121b5c" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={archivo.variable}>
      <head>
        {/* Optional error reports: forwarded only when a collector is configured. */}
        <script dangerouslySetInnerHTML={{ __html: clientErrorScript(withBasePath("/api/client-error")) }} />
      </head>
      <body className="antialiased">
        <div className="scene">
          <NavBar authEnabled={authEnabled()} tryPage={tryApp() !== null} />
          {children}
        </div>
      </body>
    </html>
  );
}
