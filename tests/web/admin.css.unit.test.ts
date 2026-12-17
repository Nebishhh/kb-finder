import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const CSS = readFileSync(join(ROOT, "app/admin/stats/admin-stats.module.css"), "utf8")
  // Comments may mention anything; only the rules are checked.
  .replace(/\/\*[\s\S]*?\*\//g, "");

// Every selector list in the file, at-rule preludes left out.
function selectors(css: string): string[] {
  const out: string[] = [];
  for (const m of css.matchAll(/([^{}]+)\{/g)) {
    const prelude = m[1].trim();
    if (prelude.startsWith("@")) continue;
    out.push(...prelude.split(",").map((s) => s.trim()));
  }
  return out;
}

const ALLOWED_VARS = ["--canvas", "--ink", "--muted", "--rule", "--link", "--field", "--signal"];

describe("admin stats CSS", () => {
  it("has selectors to check", () => {
    expect(selectors(CSS).length).toBeGreaterThan(10);
  });

  it("names every class admin-", () => {
    const local = CSS.replace(/:global\([^)]*\)/g, "");
    const classes = [...local.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1]);
    expect(classes.length).toBeGreaterThan(0);
    for (const c of classes) expect(c, c).toMatch(/^admin-/);
  });

  it("uses :global only under .admin-chart, for Recharts classes", () => {
    for (const sel of selectors(CSS)) {
      if (!sel.includes(":global")) continue;
      // .admin-chart itself, optionally with a variant class on the same element.
      expect(sel, sel).toMatch(
        /^\.admin-chart(?:\.admin-chart-[\w-]+)?\s+:global\(\.recharts-[^)]*\)$/,
      );
    }
  });

  it("never touches :root or defines a variable", () => {
    expect(CSS).not.toMatch(/:root/);
    expect(CSS).not.toMatch(/(^|[;{\s])--[\w-]+\s*:/);
  });

  it("reads only the theme's existing variables", () => {
    const used = new Set([...CSS.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]));
    expect(used.size).toBeGreaterThan(0);
    for (const v of used) expect(ALLOWED_VARS, v).toContain(v);
  });

  it("draws the cap line in --ink", () => {
    expect(CSS).toMatch(/\.recharts-reference-line-line\)\s*\{[^}]*stroke:\s*var\(--ink\)/);
  });
});
