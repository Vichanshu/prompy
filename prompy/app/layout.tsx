import type { Metadata } from "next";
import "@fontsource/cormorant-garamond/500.css";
import "@fontsource/cormorant-garamond/500-italic.css";
import "@fontsource/dm-sans/400.css";
import "@fontsource/dm-sans/500.css";
import "@fontsource/dm-sans/600.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/700.css";
import { DemoProvider } from "@/components/providers/demo-provider";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import "./globals.css";
import "@/styles/base.css";
import "@/styles/shell.css";
import "@/styles/auth.css";
import "@/styles/discovery.css";
import "@/styles/card-output.css";
import "@/styles/hero.css";
import "@/styles/story.css";
import "@/styles/browse.css";
import "@/styles/detail.css";
import "@/styles/workspace.css";
import "@/styles/profile.css";
import "@/styles/taxonomy.css";
import "@/styles/library.css";
import "@/styles/dashboard.css";
import "@/styles/responsive.css";

export const metadata: Metadata = {
  title: "Prompy — prompts for real life",
  description: "Discover and share useful prompts for study, work, and life.",
  robots: { index: false, follow: false },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        <DemoProvider>
          <SiteHeader />
          <div id="main-content" tabIndex={-1} className="skip-target">
            {children}
          </div>
          <SiteFooter />
        </DemoProvider>
      </body>
    </html>
  );
}
