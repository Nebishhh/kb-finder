import { readFileSync } from "node:fs";
import { join } from "node:path";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import GatePage from "@/app/gate/page";
import RootLayout from "@/app/layout";
import SearchClient from "@/app/search-client";
import ThemeToggle from "@/app/theme-toggle";
import {
  THEME_INIT_SCRIPT,
  THEME_STORAGE_KEY,
  applyTheme,
  nextTheme,
  parseSavedTheme,
  readSavedTheme,
  resolveTheme,
  toggleLabel,
  toggleTheme,
  type RootLike,
  type StorageLike,
} from "@/lib/theme";

// Offline: no DOM. The toggle's logic is pure and runs against fakes; the
// static markup is rendered without effects.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("next/font/google", () => ({
  Atkinson_Hyperlegible_Next: () => ({ variable: "font-sans" }),
}));

const ROOT = join(__dirname, "..", "..");

function fakeStorage(initial?: string, opts: { throws?: boolean } = {}) {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(THEME_STORAGE_KEY, initial);
  const guard = () => {
    if (opts.throws) throw new Error("storage blocked");
  };
  const storage: StorageLike = {
    getItem: (key) => {
      guard();
      return data.get(key) ?? null;
    },
    setItem: (key, value) => {
      guard();
      data.set(key, value);
    },
    removeItem: (key) => {
      guard();
      data.delete(key);
    },
  };
  return { storage, data };
}

function fakeRoot() {
  const attrs = new Map<string, string>();
  const root: RootLike = {
    setAttribute: (name, value) => void attrs.set(name, value),
    removeAttribute: (name) => void attrs.delete(name),
  };
  return { root, attrs };
}

// Runs the exact inline script text against fake globals.
function runInitScript(storage: StorageLike | "missing", root: RootLike): void {
  const documentElement = root;
  const run = new Function("localStorage", "document", THEME_INIT_SCRIPT);
  run(storage === "missing" ? undefined : storage, { documentElement });
}

describe("no saved value follows the system", () => {
  it("resolves to the system theme", () => {
    expect(resolveTheme(null, true)).toBe("dark");
    expect(resolveTheme(null, false)).toBe("light");
  });

  it("sets no attribute on load and removes any on apply", () => {
    const { storage } = fakeStorage();
    const { root, attrs } = fakeRoot();
    runInitScript(storage, root);
    expect(attrs.has("data-theme")).toBe(false);
    attrs.set("data-theme", "dark");
    applyTheme(root, null);
    expect(attrs.has("data-theme")).toBe(false);
  });
});

describe("a click saves the opposite theme", () => {
  it("saves dark when the system is light", () => {
    const { storage, data } = fakeStorage();
    const { root, attrs } = fakeRoot();
    expect(toggleTheme(storage, root, false)).toBe("dark");
    expect(data.get(THEME_STORAGE_KEY)).toBe("dark");
    expect(attrs.get("data-theme")).toBe("dark");
  });

  it("saves light when the system is dark", () => {
    const { storage, data } = fakeStorage();
    const { root, attrs } = fakeRoot();
    expect(toggleTheme(storage, root, true)).toBe("light");
    expect(data.get(THEME_STORAGE_KEY)).toBe("light");
    expect(attrs.get("data-theme")).toBe("light");
  });

  it("still applies the choice when saving fails", () => {
    const { storage } = fakeStorage(undefined, { throws: true });
    const { root, attrs } = fakeRoot();
    expect(toggleTheme(storage, root, false)).toBe("dark");
    expect(attrs.get("data-theme")).toBe("dark");
  });

  it("works with no storage at all", () => {
    const { root, attrs } = fakeRoot();
    expect(toggleTheme(null, root, true)).toBe("light");
    expect(attrs.get("data-theme")).toBe("light");
  });
});

describe("a click that matches the system clears the saved value", () => {
  it("clears when the opposite of the saved theme is the system theme", () => {
    const { storage, data } = fakeStorage("light");
    const { root, attrs } = fakeRoot();
    attrs.set("data-theme", "light");
    expect(toggleTheme(storage, root, true)).toBe("dark");
    expect(data.has(THEME_STORAGE_KEY)).toBe(false);
    expect(attrs.has("data-theme")).toBe(false);
  });

  it("two clicks return to following the system", () => {
    for (const systemDark of [true, false]) {
      const { storage, data } = fakeStorage();
      const { root, attrs } = fakeRoot();
      toggleTheme(storage, root, systemDark);
      expect(data.has(THEME_STORAGE_KEY)).toBe(true);
      toggleTheme(storage, root, systemDark);
      expect(data.has(THEME_STORAGE_KEY)).toBe(false);
      expect(attrs.has("data-theme")).toBe(false);
    }
  });

  it("nextTheme reports the saved value to keep (null clears)", () => {
    expect(nextTheme(null, false)).toEqual({ theme: "dark", saved: "dark" });
    expect(nextTheme("dark", false)).toEqual({ theme: "light", saved: null });
    expect(nextTheme("light", true)).toEqual({ theme: "dark", saved: null });
    // A stale saved value equal to the system theme still saves the opposite.
    expect(nextTheme("dark", true)).toEqual({ theme: "light", saved: "light" });
  });
});

describe("a saved value is restored on load", () => {
  it.each(["light", "dark"] as const)("applies %s through the inline script", (saved) => {
    const { storage } = fakeStorage(saved);
    const { root, attrs } = fakeRoot();
    runInitScript(storage, root);
    expect(attrs.get("data-theme")).toBe(saved);
  });

  it("reads the saved value", () => {
    expect(readSavedTheme(fakeStorage("dark").storage)).toBe("dark");
    expect(readSavedTheme(null)).toBeNull();
  });
});

describe("an invalid saved value falls back to the system", () => {
  it.each(["blue", "", "DARK", "Light", "null", '"dark"', "dark "])(
    "ignores %j",
    (junk) => {
      expect(parseSavedTheme(junk)).toBeNull();
      const { storage } = fakeStorage(junk);
      const { root, attrs } = fakeRoot();
      runInitScript(storage, root);
      expect(attrs.has("data-theme")).toBe(false);
      expect(resolveTheme(readSavedTheme(storage), true)).toBe("dark");
      expect(resolveTheme(readSavedTheme(storage), false)).toBe("light");
    },
  );

  it("does not crash when storage throws or is missing", () => {
    const { root, attrs } = fakeRoot();
    runInitScript(fakeStorage(undefined, { throws: true }).storage, root);
    runInitScript("missing", root);
    expect(attrs.has("data-theme")).toBe(false);
    expect(readSavedTheme(fakeStorage(undefined, { throws: true }).storage)).toBeNull();
  });
});

describe("label and markup", () => {
  it("the label says what the click switches to", () => {
    expect(toggleLabel("light")).toBe("Switch to dark theme");
    expect(toggleLabel("dark")).toBe("Switch to light theme");
  });

  it("renders one keyboard-reachable button with both icons and a neutral first label", () => {
    const html = renderToStaticMarkup(createElement(ThemeToggle));
    expect(html).toMatch(/^<button type="button" class="theme-toggle" aria-label="Switch color theme">/);
    expect(html).toContain("theme-icon--moon");
    expect(html).toContain("theme-icon--sun");
    expect(html.match(/aria-hidden="true"/g)).toHaveLength(2);
  });

  it("shows the toggle on the login page and the search page", () => {
    const gate = renderToStaticMarkup(GatePage());
    expect(gate.match(/class="theme-toggle"/g)).toHaveLength(1);
    const search = renderToStaticMarkup(createElement(SearchClient, { mode: "lexical" }));
    expect(search.match(/class="theme-toggle"/g)).toHaveLength(1);
    expect(search).toContain('<span class="mode-label">Keyword search</span>');
  });

  it("puts the init script in the head, before the body", () => {
    const html = renderToStaticMarkup(
      RootLayout({ params: Promise.resolve({}), children: createElement("main") }),
    );
    const head = html.match(/<head>[\s\S]*<\/head>/)?.[0] ?? "";
    expect(head).toContain("<script>");
    expect(head).toContain(JSON.stringify(THEME_STORAGE_KEY));
    expect(html.indexOf("<script>")).toBeLessThan(html.indexOf("<body"));
  });
});

describe("globals.css", () => {
  const css = readFileSync(join(ROOT, "app", "globals.css"), "utf8");

  // The custom-property declarations inside the block that starts at `opener`.
  function declarations(opener: string): string[] {
    const start = css.indexOf(opener);
    expect(start).toBeGreaterThan(-1);
    const body = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
    return body
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.startsWith("--"));
  }

  it("keeps the saved-dark block identical to the system-dark fallback", () => {
    const saved = declarations(':root[data-theme="dark"] {');
    const fallback = declarations(":root:not([data-theme]) {");
    expect(saved.length).toBeGreaterThan(0);
    expect(fallback).toEqual(saved);
  });

  it("applies dark from the media query only when nothing is saved", () => {
    expect(css).toContain("@media (prefers-color-scheme: dark) {\n  :root:not([data-theme]) {");
    expect(css).not.toMatch(/@media \(prefers-color-scheme: dark\) \{\s*:root \{/);
  });
});
