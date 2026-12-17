import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import AdminStatsPage, { dynamic, metadata } from "@/app/admin/stats/page";
import { buildStats, loadAdminStats, type AdminStats } from "@/lib/admin/stats";
import { GATE_FAIL_DAY_KIND, GLOBAL_DAY_KIND } from "@/lib/limits/config";

// Offline: no DOM and no database. The stats loader and the request headers are
// faked; redirect throws like Next's does; the chart loader (next/dynamic,
// browser only) renders nothing here.
const cookie = { value: null as string | null };

vi.mock("next/headers", () => ({
  headers: async () => new Headers(cookie.value === null ? {} : { cookie: cookie.value }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
}));
vi.mock("@/lib/admin/stats", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/admin/stats")>()),
  loadAdminStats: vi.fn(),
}));
vi.mock("@/app/admin/stats/stats-charts-loader", () => ({
  default: () => null,
}));

const load = vi.mocked(loadAdminStats);
const NOW = new Date();
const TODAY = NOW.toISOString().slice(0, 10);

function sampleStats(searchesToday: number, failsToday: number): AdminStats {
  return buildStats(
    [
      { kind: GLOBAL_DAY_KIND, window_start: new Date(`${TODAY}T00:00:00Z`), count: searchesToday },
      { kind: GATE_FAIL_DAY_KIND, window_start: new Date(`${TODAY}T00:00:00Z`), count: failsToday },
    ],
    NOW,
  );
}

async function renderPage(): Promise<string> {
  return renderToStaticMarkup(await AdminStatsPage());
}

beforeEach(() => {
  cookie.value = null;
  load.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("admin stats page config", () => {
  it("is never cached and never indexed", () => {
    expect(dynamic).toBe("force-dynamic");
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});

describe("admin stats page gate", () => {
  it("redirects to /gate without a valid cookie and never runs the query", async () => {
    process.env.ACCESS_PASSWORD = "123456"; // cleared again by setup.ts
    process.env.GATE_COOKIE_SECRET = "x".repeat(64);
    cookie.value = "kbf_gate=v1.123.not-a-valid-mac";
    await expect(renderPage()).rejects.toThrow("NEXT_REDIRECT /gate");
    expect(load).not.toHaveBeenCalled();
  });

  it("redirects to /gate when the gate is misconfigured and never runs the query", async () => {
    // No ACCESS_PASSWORD or GATE_COOKIE_SECRET: checkGate says misconfigured.
    await expect(renderPage()).rejects.toThrow("NEXT_REDIRECT /gate");
    expect(load).not.toHaveBeenCalled();
  });
});

describe("admin stats page content", () => {
  beforeEach(() => {
    process.env.ACCESS_GATE = "off"; // VERCEL is unset, so the gate is open
  });

  it("renders both cards with today's counts against the caps", async () => {
    load.mockResolvedValue(sampleStats(412, 3));
    const html = await renderPage();
    expect(load).toHaveBeenCalledTimes(1);
    expect(html).toContain("Searches today");
    expect(html).toContain("Wrong PINs today");
    expect(html).toMatch(/>412<\/span><span[^>]*> \/ 2,000</);
    expect(html).toMatch(/>3<\/span><span[^>]*> \/ 100</);
    expect(html).toMatch(/UTC day\. Resets at [67] PM C[SD]T\./);
    expect(html).toContain("Counts include requests turned away");
  });

  it("shows a count past the cap as is and fills the bar to 100%", async () => {
    load.mockResolvedValue(sampleStats(2050, 0));
    const html = await renderPage();
    expect(html).toMatch(/>2,050<\/span><span[^>]*> \/ 2,000</);
    expect(html).toContain("width:100%");
    expect(html).not.toMatch(/width:1[0-9]{2}\.|width:[2-9][0-9]{2}/);
  });

  it("renders a closed daily table per chart, newest first", async () => {
    load.mockResolvedValue(sampleStats(412, 3));
    const html = await renderPage();
    const tables = html.match(/<details[^>]*>[\s\S]*?<\/details>/g) ?? [];
    expect(tables).toHaveLength(2);
    for (const t of tables) {
      expect(t).not.toMatch(/<details[^>]*\sopen/);
      expect(t).toContain("Show daily numbers");
      expect(t).toContain("Date (UTC)");
      expect((t.match(/<tr>/g) ?? []).length).toBe(31); // header + 30 days
    }
    const firstRow = (tables[0] ?? "").match(/<tbody><tr><td>([^<]*)<\/td><td>([^<]*)</);
    expect(firstRow?.[2]).toBe("412");
  });

  it("shows the fixed text and logs only the error summary when the query fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    load.mockRejectedValue(Object.assign(new Error("secret detail"), { code: "57014" }));
    const html = await renderPage();
    expect(html).toContain("Stats are unavailable right now.");
    expect(html).not.toContain("Searches today");
    expect(html).not.toContain("secret detail");
    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith("admin stats failed: Error 57014");
  });
});
