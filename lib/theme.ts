// Light/dark theme choice. Pure functions, no React and no DOM globals, so the
// logic runs in node tests. The choice lives only in this browser's
// localStorage: no cookie, no server, no account. With nothing saved there is
// no data-theme attribute and the page follows the system (the CSS media query).

export const THEME_STORAGE_KEY = "kb-theme";

export type Theme = "light" | "dark";

export type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

export type RootLike = {
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
};

// Exactly "light" or "dark"; anything else (wrong case, junk, empty) is no
// saved choice.
export function parseSavedTheme(raw: string | null | undefined): Theme | null {
  return raw === "light" || raw === "dark" ? raw : null;
}

// The theme in effect: the saved choice, else the system's.
export function resolveTheme(saved: Theme | null, systemDark: boolean): Theme {
  if (saved !== null) return saved;
  return systemDark ? "dark" : "light";
}

// A click goes to the opposite of the theme in effect. When that is the
// system's own theme, the saved choice is cleared (null) so the page follows
// the system again; otherwise the new theme is saved.
export function nextTheme(
  saved: Theme | null,
  systemDark: boolean,
): { theme: Theme; saved: Theme | null } {
  const target: Theme = resolveTheme(saved, systemDark) === "dark" ? "light" : "dark";
  const system: Theme = systemDark ? "dark" : "light";
  return { theme: target, saved: target === system ? null : target };
}

// What the button will do when clicked.
export function toggleLabel(theme: Theme): string {
  return theme === "dark" ? "Switch to light theme" : "Switch to dark theme";
}

// Storage can be missing or throw (blocked storage, private modes): that is
// the same as nothing saved.
export function readSavedTheme(storage: StorageLike | null): Theme | null {
  if (storage === null) return null;
  try {
    return parseSavedTheme(storage.getItem(THEME_STORAGE_KEY));
  } catch {
    return null;
  }
}

// null removes the attribute, so the media query applies.
export function applyTheme(root: RootLike, saved: Theme | null): void {
  if (saved === null) root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", saved);
}

// One click: saves or clears the choice, applies it, and returns the theme now
// in effect. A failed write still applies the choice for this page view.
export function toggleTheme(
  storage: StorageLike | null,
  root: RootLike,
  systemDark: boolean,
): Theme {
  const { theme, saved } = nextTheme(readSavedTheme(storage), systemDark);
  if (storage !== null) {
    try {
      if (saved === null) storage.removeItem(THEME_STORAGE_KEY);
      else storage.setItem(THEME_STORAGE_KEY, saved);
    } catch {
      // Not saved; the choice still applies until the page is closed.
    }
  }
  applyTheme(root, saved);
  return theme;
}

// The browser's localStorage, or null when it is missing or blocked.
export function browserStorage(): StorageLike | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

// Runs inline in <head>, before first paint, so a saved choice never flashes
// the wrong theme. It must stay a self-contained string: no imports and no
// shared variables. Tests run this exact text.
export const THEME_INIT_SCRIPT = `try{var t=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)});if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}`;
