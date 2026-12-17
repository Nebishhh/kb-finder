import "server-only";

import { getPool } from "@/lib/db";
import {
  DAILY_SEARCH_CAP,
  GATE_FAIL_CAP,
  GATE_FAIL_DAY_KIND,
  GLOBAL_DAY_KIND,
} from "@/lib/limits/config";

import type { DayCount } from "./format";

// Read-only stats for /admin/stats: the global daily counters the two caps
// already keep in kb_rate_counters (search_global_day, gate_fail_global_day).
// One SELECT through the app's pool; nothing is written. Each count includes
// requests turned away after the cap was hit, because the cap statement counts
// a request before it decides (lib/limits/daily-cap.ts).

export const STATS_DAYS = 30;

export const STATS_SQL =
  "select kind, window_start, count from kb_rate_counters " +
  "where kind in ($1, $2) and window_start >= $3 order by window_start";

export type SeriesStats = {
  // STATS_DAYS entries, oldest to newest, ending today (UTC). Missing days are 0.
  days: DayCount[];
  today: number;
  cap: number;
};

export type AdminStats = {
  searches: SeriesStats;
  gateFails: SeriesStats;
};

export class StatsError extends Error {
  readonly code = "STATS_BAD_ROW";
  constructor() {
    super("stats bad row");
    this.name = "StatsError";
  }
}

export type StatsRow = { kind: unknown; window_start: unknown; count: unknown };

export type StatsQueryFn = (
  text: string,
  params: unknown[],
) => Promise<{ rows: StatsRow[] }>;

const DAY_MS = 24 * 60 * 60 * 1000;

export function utcDayKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

// Midnight UTC of the oldest day in the window.
export function windowStart(now: Date): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (STATS_DAYS - 1)),
  );
}

// The STATS_DAYS UTC day keys, oldest to newest, ending with now's day.
export function dayKeys(now: Date): string[] {
  const start = windowStart(now).getTime();
  return Array.from({ length: STATS_DAYS }, (_, i) => utcDayKey(new Date(start + i * DAY_MS)));
}

function rowDay(value: unknown): string {
  const d = value instanceof Date ? value : typeof value === "string" ? new Date(value) : null;
  if (d === null || Number.isNaN(d.getTime())) throw new StatsError();
  return utcDayKey(d);
}

function series(keys: string[], counts: Map<string, number>, cap: number): SeriesStats {
  const days = keys.map((date) => ({ date, count: counts.get(date) ?? 0 }));
  return { days, today: days[days.length - 1].count, cap };
}

// Pure: rows to two zero-filled series. Rows outside the window, or of another
// kind, are ignored; a row with a bad date or count throws StatsError.
export function buildStats(rows: readonly StatsRow[], now: Date): AdminStats {
  const keys = dayKeys(now);
  const inWindow = new Set(keys);
  const searches = new Map<string, number>();
  const gateFails = new Map<string, number>();
  for (const row of rows) {
    const target =
      row.kind === GLOBAL_DAY_KIND ? searches : row.kind === GATE_FAIL_DAY_KIND ? gateFails : null;
    if (target === null) continue;
    const day = rowDay(row.window_start);
    if (!inWindow.has(day)) continue;
    const count = row.count;
    if (typeof count !== "number" || !Number.isInteger(count) || count < 0) {
      throw new StatsError();
    }
    target.set(day, (target.get(day) ?? 0) + count);
  }
  return {
    searches: series(keys, searches, DAILY_SEARCH_CAP),
    gateFails: series(keys, gateFails, GATE_FAIL_CAP),
  };
}

export type StatsDeps = {
  query: StatsQueryFn;
  now: () => Date;
};

export function makeLoadAdminStats(deps: StatsDeps): () => Promise<AdminStats> {
  return async () => {
    const now = deps.now();
    const result = await deps.query(STATS_SQL, [
      GLOBAL_DAY_KIND,
      GATE_FAIL_DAY_KIND,
      windowStart(now).toISOString(),
    ]);
    return buildStats(result.rows, now);
  };
}

export const loadAdminStats: () => Promise<AdminStats> = makeLoadAdminStats({
  query: (text, params) => getPool().query<StatsRow>(text, params),
  now: () => new Date(),
});
