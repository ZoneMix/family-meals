import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import "./styles/base.css";
import "./styles/controls.css";
import "./styles/lists.css";
import "./styles/screens.css";
import "./styles/scan.css";
import "./styles/make.css";
import "./styles/motion.css";

const font = localFont({
  src: "./figtree.woff2",
  weight: "300 900",
  variable: "--font",
  fallback: ["system-ui", "sans-serif"],
});

export const metadata: Metadata = {
  title: "Family Meals",
  description: "Recipes, the week's plan, the pantry and the grocery list.",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "Meals", statusBarStyle: "default" },
  other: { "apple-mobile-web-app-capable": "yes" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#111418" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={font.variable}>
      <head>
        {/* Behind the home sign-in the manifest only loads when cookies are sent with it. */}
        <link rel="manifest" href="/manifest.webmanifest" crossOrigin="use-credentials" />
        <link rel="icon" href="/icon-192.png" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
      </head>
      <body>{children}</body>
    </html>
  );
}
