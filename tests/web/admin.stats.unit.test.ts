import { describe, expect, it, vi } from "vitest";

import {
  capPercent,
  formatLongDay,
  formatShortDay,
  isWarn,
  resetTimeCentral,
  showCapLine,
  tickDates,
  tooltipText,
  type DayCount,
} from "@/lib/admin/format";
import {
  buildStats,
  dayKeys,
  makeLoadAdminStats,
  STATS_DAYS,
  STATS_SQL,
  StatsError,
  windowStart,
  type StatsRow,
} from "@/lib/admin/stats";
import {
  DAILY_SEARCH_CAP,
  GATE_FAIL_CAP,
  GATE_FAIL_DAY_KIND,
  GLOBAL_DAY_KIND,
} from "@/lib/limits/config";

const NOW = new Date("2026-12-17T15:30:00Z");

function row(kind: string, day: string, count: number): StatsRow {
  return { kind, window_start: new Date(`${day}T00:00:00Z`), count };
}

describe("stats query", () => {
  it("is one read-only select statement", () => {
    const sql = STATS_SQL.trim().toLowerCase();
    expect(sql.startsWith("select ")).toBe(true);
    expect(sql).not.toContain(";");
    for (const word of ["insert", "update", "delete", "merge"]) {
      expect(sql).not.toMatch(new RegExp(`\\b${word}\\b`));
    }
  });

  it("is exactly the approved statement", () => {
    expect(STATS_SQL).toBe(
      "select kind, window_start, count from kb_rate_counters " +
        "where kind in ($1, $2) and window_start >= $3 order by window_start",
    );
  });

  it("is sent once with both kinds and the window start", async () => {
    const query = vi.fn(async () => ({ rows: [] as StatsRow[] }));
    const load = makeLoadAdminStats({ query, now: () => NOW });
    await load();
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(STATS_SQL, [
      GLOBAL_DAY_KIND,
      GATE_FAIL_DAY_KIND,
      "2026-11-18T00:00:00.000Z",
    ]);
  });

  it("passes a query error through to the caller", async () => {
    const load = makeLoadAdminStats({
      query: async () => {
        throw new Error("boom");
      },
      now: () => NOW,
    });
    await expect(load()).rejects.toThrow("boom");
  });
});

describe("day window", () => {
  it("is 30 UTC days, oldest to newest, ending today", () => {
    const keys = dayKeys(NOW);
    expect(STATS_DAYS).toBe(30);
    expect(keys).toHaveLength(30);
    expect(keys[0]).toBe("2026-11-18");
    expect(keys[29]).toBe("2026-12-17");
    expect([...keys].sort()).toEqual(keys);
    expect(new Set(keys).size).toBe(30);
    expect(windowStart(NOW).toISOString()).toBe("2026-11-18T00:00:00.000Z");
  });

  it("puts 23:59:59Z and the next 00:00:00Z on different days", () => {
    const late = dayKeys(new Date("2026-12-16T23:59:59Z"));
    const early = dayKeys(new Date("2026-12-17T00:00:00Z"));
    expect(late[29]).toBe("2026-12-16");
    expect(early[29]).toBe("2026-12-17");
  });

  it("crosses a month and a year boundary", () => {
    const keys = dayKeys(new Date("2027-01-05T12:00:00Z"));
    expect(keys[0]).toBe("2026-12-07");
    expect(keys).toContain("2026-12-31");
    expect(keys).toContain("2027-01-01");
    expect(keys[29]).toBe("2027-01-05");
  });
});

describe("buildStats", () => {
  it("zero-fills days with no row", () => {
    const stats = buildStats([], NOW);
    for (const s of [stats.searches, stats.gateFails]) {
      expect(s.days).toHaveLength(30);
      expect(s.days.every((d) => d.count === 0)).toBe(true);
      expect(s.today).toBe(0);
    }
    expect(stats.searches.cap).toBe(DAILY_SEARCH_CAP);
    expect(stats.gateFails.cap).toBe(GATE_FAIL_CAP);
  });

  it("puts each kind's rows on their day and today's count in today", () => {
    const stats = buildStats(
      [
        row(GLOBAL_DAY_KIND, "2026-11-18", 5),
        row(GATE_FAIL_DAY_KIND, "2026-12-01", 2),
        row(GLOBAL_DAY_KIND, "2026-12-17", 2050),
        row(GATE_FAIL_DAY_KIND, "2026-12-17", 3),
      ],
      NOW,
    );
    expect(stats.searches.days[0]).toEqual({ date: "2026-11-18", count: 5 });
    expect(stats.searches.today).toBe(2050);
    expect(stats.gateFails.days.find((d) => d.date === "2026-12-01")?.count).toBe(2);
    expect(stats.gateFails.today).toBe(3);
    expect(stats.searches.days.find((d) => d.date === "2026-12-01")?.count).toBe(0);
  });

  it("ignores rows outside the window and of other kinds", () => {
    const stats = buildStats(
      [
        row(GLOBAL_DAY_KIND, "2026-11-17", 99),
        row(GLOBAL_DAY_KIND, "2026-12-18", 99),
        row("search_ip_day", "2026-12-10", 99),
      ],
      NOW,
    );
    expect(stats.searches.days.every((d) => d.count === 0)).toBe(true);
    expect(stats.gateFails.days.every((d) => d.count === 0)).toBe(true);
  });

  it("accepts window_start as an ISO string", () => {
    const stats = buildStats(
      [{ kind: GLOBAL_DAY_KIND, window_start: "2026-12-17T00:00:00+00:00", count: 7 }],
      NOW,
    );
    expect(stats.searches.today).toBe(7);
  });

  it("rejects a bad count or date", () => {
    expect(() =>
      buildStats([{ kind: GLOBAL_DAY_KIND, window_start: new Date(NOW), count: "7" }], NOW),
    ).toThrow(StatsError);
    expect(() =>
      buildStats([{ kind: GLOBAL_DAY_KIND, window_start: "not a date", count: 7 }], NOW),
    ).toThrow(StatsError);
  });
});

describe("format", () => {
  it("formats days in UTC", () => {
    expect(formatShortDay("2026-12-12")).toBe("Dec 12");
    expect(formatLongDay("2026-12-12")).toBe("Dec 12, 2026");
    expect(tooltipText({ date: "2026-12-12", count: 512 })).toBe("Dec 12 (UTC): 512");
    expect(tooltipText({ date: "2026-12-12", count: 2050 })).toBe("Dec 12 (UTC): 2,050");
  });

  it("gives the reset time in Central time from the date", () => {
    expect(resetTimeCentral(new Date("2026-12-17T15:00:00Z"))).toBe("6 PM CST");
    expect(resetTimeCentral(new Date("2026-07-04T15:00:00Z"))).toBe("7 PM CDT");
  });

  it("caps the bar at 100% and warns from 80%", () => {
    expect(capPercent(412, 2000)).toBeCloseTo(20.6);
    expect(capPercent(2050, 2000)).toBe(100);
    expect(isWarn(1599, 2000)).toBe(false);
    expect(isWarn(1600, 2000)).toBe(true);
    expect(isWarn(2050, 2000)).toBe(true);
  });

  it("shows the cap line only when a day reaches 80% of the cap", () => {
    const days = (n: number): DayCount[] => [
      { date: "2026-12-16", count: 1 },
      { date: "2026-12-17", count: n },
    ];
    expect(showCapLine(days(79), 100)).toBe(false);
    expect(showCapLine(days(80), 100)).toBe(true);
  });

  it("labels about every 7 days, ending with today", () => {
    const days = dayKeys(NOW).map((date) => ({ date, count: 0 }));
    expect(tickDates(days)).toEqual([
      "2026-11-19",
      "2026-11-26",
      "2026-12-03",
      "2026-12-10",
      "2026-12-17",
    ]);
  });
});
