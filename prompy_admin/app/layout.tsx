import type { Metadata } from "next";
import { connection } from "next/server";
import "@fontsource/dm-sans/400.css";
import "@fontsource/dm-sans/500.css";
import "@fontsource/dm-sans/600.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/700.css";
import "./globals.css";
import "@/styles/shell.css";
import "@/styles/auth.css";
import "@/styles/review.css";
import "@/styles/curation.css";
import "@/styles/settings.css";

export const metadata: Metadata = {
  title: { default: "Prompy Admin", template: "%s · Prompy Admin" },
  description: "Staff tools for Prompy.",
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Render every page per request: the CSP nonce is made per request, and
  // static pages are built before any request exists.
  await connection();
  return (
    <html lang="en">
      <body>
        {children}
      </body>
    </html>
  );
}
