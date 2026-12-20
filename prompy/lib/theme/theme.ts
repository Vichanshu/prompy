/**
 * Light and dark theme rules, shared by the inline start-up script and the
 * ThemeProvider (issue #121). Kept free of React and the DOM so it can be
 * unit tested.
 *
 * The chosen theme lives in `data-theme` on <html>; every colour in
 * styles/theme.css follows that attribute. A visitor's explicit choice is
 * saved in localStorage under THEME_STORAGE_KEY. Until they choose, the
 * device's light or dark setting is used.
 */

export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

export const THEME_STORAGE_KEY = "prompy-theme";
export const THEME_ATTRIBUTE = "data-theme";
export const DARK_QUERY = "(prefers-color-scheme: dark)";

export function isTheme(value: unknown): value is Theme {
  return value === "light" || value === "dark";
}

/** A saved choice wins; otherwise follow the device setting. */
export function resolveTheme(saved: unknown, prefersDark: boolean): Theme {
  if (isTheme(saved)) return saved;
  return prefersDark ? "dark" : "light";
}

export function otherTheme(theme: Theme): Theme {
  return theme === "dark" ? "light" : "dark";
}

/**
 * Runs in <head> before the first paint, so a dark-mode visitor never sees a
 * light flash. Must stay dependency-free and must not throw: storage can be
 * blocked, and matchMedia can be missing in old browsers.
 */
export const themeInitScript = `(function(){var t;try{t=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)})}catch(e){}if(t!=="light"&&t!=="dark"){try{t=window.matchMedia(${JSON.stringify(
  DARK_QUERY,
)}).matches?"dark":"light"}catch(e){t="light"}}document.documentElement.setAttribute(${JSON.stringify(
  THEME_ATTRIBUTE,
)},t)})()`;
