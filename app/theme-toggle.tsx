"use client";

import { useEffect, useState } from "react";

import {
  browserStorage,
  readSavedTheme,
  resolveTheme,
  toggleLabel,
  toggleTheme,
  type Theme,
} from "@/lib/theme";

const DARK_QUERY = "(prefers-color-scheme: dark)";

// The label before the page knows the theme (server HTML and first render).
const NEUTRAL_LABEL = "Switch color theme";

// A quiet icon button. Both icons are always in the markup and CSS shows the
// one for the theme the click would switch to, so the icon is right on first
// paint, before any script runs. The saved choice itself is applied earlier
// still, by the inline script in the layout's <head>.
export default function ThemeToggle() {
  // null until mounted: the server cannot know the theme in effect.
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    const query = window.matchMedia(DARK_QUERY);
    const sync = () => setTheme(resolveTheme(readSavedTheme(browserStorage()), query.matches));
    sync();
    // With no saved choice, the theme follows the system while the page is open.
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  function onClick() {
    const systemDark = window.matchMedia(DARK_QUERY).matches;
    setTheme(toggleTheme(browserStorage(), document.documentElement, systemDark));
  }

  return (
    <button
      type="button"
      className="theme-toggle"
      aria-label={theme === null ? NEUTRAL_LABEL : toggleLabel(theme)}
      onClick={onClick}
    >
      <svg
        className="theme-icon theme-icon--moon"
        aria-hidden="true"
        focusable="false"
        viewBox="0 0 20 20"
        width="20"
        height="20"
      >
        <path d="M16.5 11.5A6.5 6.5 0 1 1 8.5 3.5a5.2 5.2 0 0 0 8 8Z" />
      </svg>
      <svg
        className="theme-icon theme-icon--sun"
        aria-hidden="true"
        focusable="false"
        viewBox="0 0 20 20"
        width="20"
        height="20"
      >
        <circle cx="10" cy="10" r="3.5" />
        <path d="M10 2v2M10 16v2M2 10h2M16 10h2M4.3 4.3l1.4 1.4M14.3 14.3l1.4 1.4M4.3 15.7l1.4-1.4M14.3 5.7l1.4-1.4" />
      </svg>
    </button>
  );
}
