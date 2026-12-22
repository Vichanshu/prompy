import type { Metadata } from "next";
import "@fontsource/cormorant-garamond/500.css";
import "@fontsource/cormorant-garamond/500-italic.css";
import "@fontsource/dm-sans/400.css";
import "@fontsource/dm-sans/500.css";
import "@fontsource/dm-sans/600.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/700.css";
import { connection } from "next/server";
import { Analytics } from "@/components/analytics/track-page";
import { DemoProvider } from "@/components/providers/demo-provider";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { collectionOn } from "@/lib/server/analytics/settings";
import { themeInitScript } from "@/lib/theme/theme";
import { BRAND_SLOGAN } from "@/lib/brand";
import "./globals.css";
import "@/styles/theme.css";
import "@/styles/base.css";
import "@/styles/shell.css";
import "@/styles/auth.css";
import "@/styles/discovery.css";
import "@/styles/markdown.css";
import "@/styles/hero.css";
import "@/styles/story.css";
import "@/styles/browse.css";
import "@/styles/detail.css";
import "@/styles/workspace.css";
import "@/styles/profile.css";
import "@/styles/taxonomy.css";
import "@/styles/library.css";
import "@/styles/dashboard.css";
import "@/styles/trending.css";
import "@/styles/responsive.css";
import { siteUrl } from "@/lib/seo/site";

// Every page is kept out of search results unless it opts in with pageMetadata()
// (lib/seo/metadata.ts): a new page is private to search engines until someone decides otherwise.
export const metadata: Metadata = {
  metadataBase: siteUrl(process.env),
  title: `Prompy — ${BRAND_SLOGAN}`,
  description: "Discover and share useful prompts for study, work, and life.",
  applicationName: "Prompy",
  openGraph: { siteName: "Prompy", type: "website", locale: "en_US" },
  twitter: { card: "summary_large_image" },
  robots: { index: false, follow: false },
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // Read the switch on each request, so no page is built with an old value.
  await connection();
  return (
    // The start-up script sets data-theme before paint, so React must accept
    // the attribute it finds on <html> (see lib/theme/theme.ts).
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        <ThemeProvider>
          <DemoProvider>
            {collectionOn(process.env) && <Analytics />}
            <SiteHeader />
            <div id="main-content" tabIndex={-1} className="skip-target">
              {children}
            </div>
            <SiteFooter />
          </DemoProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
