"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import {
  DARK_QUERY,
  THEME_ATTRIBUTE,
  THEME_STORAGE_KEY,
  isTheme,
  otherTheme,
  resolveTheme,
  type Theme,
} from "@/lib/theme/theme";

/**
 * The one shared theme context for the whole site (issue #121). The root
 * layout wraps every page in it, so any component can read the theme with
 * useTheme(). The current theme is the `data-theme` attribute on <html>,
 * which the start-up script sets before paint and all CSS colours follow.
 */
type ThemeContextValue = {
  /** null only during server rendering and the first hydration pass. */
  theme: Theme | null;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notify() {
  for (const listener of listeners) listener();
}

function readTheme(): Theme | null {
  const value = document.documentElement.getAttribute(THEME_ATTRIBUTE);
  return isTheme(value) ? value : null;
}

function readSaved(): Theme | null {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return isTheme(value) ? value : null;
  } catch {
    return null;
  }
}

/** Set the attribute, with a short colour transition only while switching. */
function applyTheme(theme: Theme, animate: boolean) {
  const root = document.documentElement;
  if (root.getAttribute(THEME_ATTRIBUTE) === theme) return;
  if (animate) {
    root.setAttribute("data-theme-switching", "");
    window.setTimeout(() => root.removeAttribute("data-theme-switching"), 250);
  }
  root.setAttribute(THEME_ATTRIBUTE, theme);
  notify();
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const theme = useSyncExternalStore(subscribe, readTheme, () => null);

  useEffect(() => {
    // The start-up script normally sets the theme; this covers a blocked script.
    if (!readTheme()) {
      applyTheme(resolveTheme(readSaved(), matchMedia(DARK_QUERY).matches), false);
    }
    // Follow the device setting until the visitor picks a theme.
    const media = matchMedia(DARK_QUERY);
    const onDeviceChange = () => {
      if (!readSaved()) applyTheme(media.matches ? "dark" : "light", true);
    };
    // Keep other open tabs in step with a choice made here.
    const onStorage = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY) return;
      applyTheme(resolveTheme(event.newValue, media.matches), true);
    };
    media.addEventListener("change", onDeviceChange);
    window.addEventListener("storage", onStorage);
    return () => {
      media.removeEventListener("change", onDeviceChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const setTheme = useCallback((next: Theme) => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Storage blocked: the theme still changes for this page view.
    }
    applyTheme(next, true);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(otherTheme(readTheme() ?? "light"));
  }, [setTheme]);

  const value = useMemo(
    () => ({ theme, setTheme, toggleTheme }),
    [theme, setTheme, toggleTheme],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme must be used within ThemeProvider");
  return context;
}
