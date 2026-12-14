import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import type { BeforeSendEvent } from "@vercel/analytics";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import RootLayout from "@/app/layout";
import { analyticsEnabled } from "@/lib/analytics/config";
import { beforeSend, OTHER_PATH, reducePath } from "@/lib/analytics/before-send";
import { startAnalytics, type InjectFn } from "@/lib/analytics/start";
import { THEME_INIT_SCRIPT } from "@/lib/theme";

// Offline. The client component renders nothing and injects on the client,
// so the layout test swaps it for a visible marker. tests/web/setup.ts clears
// VERCEL_ENV before each test.

vi.mock("next/font/google", () => ({
  Atkinson_Hyperlegible_Next: () => ({ variable: "font-sans" }),
}));
vi.mock("@/app/analytics", () => ({
  default: () => createElement("i", { "data-test": "analytics" }),
}));

const ROOT = process.cwd();
const MARKER = '<i data-test="analytics"></i>';

function renderLayout(): string {
  return renderToStaticMarkup(
    RootLayout({ params: Promise.resolve({}), children: createElement("main") }),
  );
}

function pageview(url: string): BeforeSendEvent {
  return { type: "pageview", url };
}

describe("analyticsEnabled", () => {
  it("is true only for VERCEL_ENV exactly production", () => {
    expect(analyticsEnabled({ VERCEL_ENV: "production" })).toBe(true);
  });

  it.each([undefined, "", "preview", "development", "Production", " production", "production "])(
    "is false for VERCEL_ENV %j",
    (value) => {
      expect(analyticsEnabled({ VERCEL_ENV: value })).toBe(false);
    },
  );
});

describe("root layout", () => {
  it("renders no analytics with the test defaults (VERCEL_ENV unset)", () => {
    expect(process.env.VERCEL_ENV).toBeUndefined();
    expect(renderLayout()).not.toContain(MARKER);
  });

  it.each(["preview", "development"])("renders no analytics on VERCEL_ENV=%s", (value) => {
    process.env.VERCEL_ENV = value;
    expect(renderLayout()).not.toContain(MARKER);
  });

  it("renders analytics exactly once on VERCEL_ENV=production", () => {
    process.env.VERCEL_ENV = "production";
    const html = renderLayout();
    expect(html.split(MARKER)).toHaveLength(2);
  });

  // Analytics is injected on the client and never appears in the server HTML.
  // The one allowed script is the inline theme init script: no src, and its
  // body exactly THEME_INIT_SCRIPT. Any other script fails.
  it("allows only the theme init script in the server HTML", () => {
    process.env.VERCEL_ENV = "production";
    const html = renderLayout();
    expect(html.match(/<script/gi)).toHaveLength(1);
    const scripts = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gi)];
    expect(scripts).toHaveLength(1);
    const [, attributes, body] = scripts[0];
    expect(attributes).not.toMatch(/\bsrc\b/i);
    expect(body).toBe(THEME_INIT_SCRIPT);
  });
});

describe("beforeSend", () => {
  it.each([
    ["https://kb.example.test/", "https://kb.example.test/"],
    ["https://kb.example.test/?q=printer%20jam", "https://kb.example.test/"],
    ["https://kb.example.test/#issue", "https://kb.example.test/"],
    ["https://kb.example.test/gate", "https://kb.example.test/gate"],
    ["https://kb.example.test/gate#x", "https://kb.example.test/gate"],
    ["https://kb.example.test/gate?next=/", "https://kb.example.test/gate"],
    ["https://kb.example.test/gate/", "https://kb.example.test/other"],
    ["https://kb.example.test/some/typed/path?x=1#y", "https://kb.example.test/other"],
    ["https://kb.example.test/api/search", "https://kb.example.test/other"],
    ["https://kb.example.test/gateway", "https://kb.example.test/other"],
    ["/?q=x", "/"],
    ["/gate#x", "/gate"],
    ["/typed?x=1", "/other"],
  ])("reduces %s to %s", (input, expected) => {
    const out = beforeSend(pageview(input));
    expect(out).toEqual({ type: "pageview", url: expected });
    expect(out?.url).not.toMatch(/[?#]/);
  });

  it("returns only type and url", () => {
    // An extra field, as a future script version might add.
    const withExtra = { ...pageview("https://kb.example.test/?q=x"), extra: "x" } as unknown as BeforeSendEvent;
    const out = beforeSend(withExtra);
    expect(Object.keys(out ?? {}).sort()).toEqual(["type", "url"]);
  });

  it("drops every custom event", () => {
    expect(beforeSend({ type: "event", url: "https://kb.example.test/" })).toBeNull();
    expect(beforeSend({ type: "event", url: "https://kb.example.test/?q=x" })).toBeNull();
  });

  it("drops a URL that does not parse", () => {
    expect(beforeSend(pageview("not a url"))).toBeNull();
    expect(beforeSend(pageview(""))).toBeNull();
  });

  it("reducePath allows only / and /gate", () => {
    expect(reducePath("/")).toBe("/");
    expect(reducePath("/gate")).toBe("/gate");
    expect(reducePath("/anything")).toBe(OTHER_PATH);
    expect(OTHER_PATH).toBe("/other");
  });
});

describe("startAnalytics", () => {
  it("calls inject once, in production mode, with our beforeSend and nothing else", () => {
    const inject = vi.fn<InjectFn>();
    startAnalytics(inject);
    expect(inject).toHaveBeenCalledTimes(1);
    expect(inject).toHaveBeenCalledWith({ mode: "production", beforeSend });
  });
});

describe("analytics static checks", () => {
  function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) return sourceFiles(full);
      return /\.(ts|tsx|js|mjs|cjs)$/.test(name) ? [full] : [];
    });
  }
  const files = [...sourceFiles(join(ROOT, "app")), ...sourceFiles(join(ROOT, "lib")), join(ROOT, "proxy.ts")];

  it("@vercel/analytics is imported only by the analytics files, never its next entry", () => {
    const importers = files.filter((f) => readFileSync(f, "utf8").includes("@vercel/analytics"));
    expect(importers.sort()).toEqual(
      [
        join(ROOT, "app", "analytics.tsx"),
        join(ROOT, "lib", "analytics", "before-send.ts"),
        join(ROOT, "lib", "analytics", "start.ts"),
      ].sort(),
    );
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toMatch(/@vercel\/analytics\/(next|react|server)/);
      expect(text, file).not.toMatch(/import\s*\{[^}]*\b(track|pageview)\b[^}]*\}\s*from\s*["']@vercel\/analytics/);
    }
  });

  it("the search page and gate form never reference analytics", () => {
    for (const f of ["app/search-client.tsx", "app/gate/gate-form.tsx", "app/page.tsx", "app/gate/page.tsx"]) {
      expect(readFileSync(join(ROOT, f), "utf8"), f).not.toMatch(/analytics|umami|vercel\/insights/i);
    }
  });

  it("@vercel/analytics is pinned exactly to 2.0.1", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    expect(pkg.dependencies["@vercel/analytics"]).toBe("2.0.1");
  });
});
