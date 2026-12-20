"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/components/providers/theme-provider";

/** Header button that switches the whole site between light and dark. */
export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const dark = theme === "dark";
  // A toggle button keeps one name; aria-pressed says whether dark is on.
  const hint = dark ? "Switch to light mode" : "Switch to dark mode";
  return (
    <button
      type="button"
      className="header-icon theme-toggle"
      aria-label="Dark mode"
      aria-pressed={theme === null ? undefined : dark}
      title={theme === null ? "Dark mode" : hint}
      onClick={toggleTheme}
    >
      {/* Both icons render and CSS shows the one for the theme you would
          switch to, so the right icon shows before hydration too. */}
      <Moon size={19} className="theme-icon-to-dark" aria-hidden="true" />
      <Sun size={19} className="theme-icon-to-light" aria-hidden="true" />
    </button>
  );
}
