import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { describe, expect, it } from "vitest";

import nextConfig from "@/next.config";
import { config as proxyConfig } from "@/proxy";

const ROOT = process.cwd();
const ADMIN_DIRS = [join(ROOT, "app", "admin"), join(ROOT, "lib", "admin")];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? files(full) : [full];
  });
}

function insideAdmin(file: string): boolean {
  return ADMIN_DIRS.some((d) => file === d || file.startsWith(d + sep));
}

const outside = [...files(join(ROOT, "app")), ...files(join(ROOT, "lib")), join(ROOT, "proxy.ts")]
  .filter((f) => !insideAdmin(f))
  .filter((f) => /\.(ts|tsx|js|mjs|cjs|css)$/.test(f));

describe("admin isolation", () => {
  it("finds the files to check", () => {
    expect(outside.length).toBeGreaterThan(20);
    expect(outside.some((f) => f.endsWith(join("app", "page.tsx")))).toBe(true);
  });

  it("no file outside the admin folders mentions /admin or imports admin code", () => {
    for (const f of outside) {
      const text = readFileSync(f, "utf8");
      const name = relative(ROOT, f);
      expect(text, name).not.toContain("/admin");
      expect(text, name).not.toMatch(/from\s+["'][^"']*admin[^"']*["']/);
    }
  });

  it("only the admin chart files import recharts", () => {
    const importers = [...files(join(ROOT, "app")), ...files(join(ROOT, "lib"))]
      .filter((f) => /\.(ts|tsx)$/.test(f))
      .filter((f) => /from\s+["']recharts["']/.test(readFileSync(f, "utf8")))
      .map((f) => relative(ROOT, f).split(sep).join("/"));
    expect(importers).toEqual(["app/admin/stats/stats-charts.tsx"]);
  });
});

describe("proxy gates the admin page", () => {
  it.each(["/admin/stats", "/admin/stats?x=1"])("matches %s", (path) => {
    const url = `https://kb.example${path}`;
    expect(unstable_doesMiddlewareMatch({ config: proxyConfig, nextConfig, url })).toBe(true);
  });
});
