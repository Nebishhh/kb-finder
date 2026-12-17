// Pure formatting for the admin stats page. No server-only, no DB, no React:
// the server page and the client charts both import it.

export type DayCount = {
  // The UTC day, YYYY-MM-DD.
  date: string;
  count: number;
};

// A day or today's count at or above this share of the cap is highlighted.
export const WARN_SHARE = 0.8;

const NUMBER = new Intl.NumberFormat("en-US");

const SHORT_DAY = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
});

const LONG_DAY = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  year: "numeric",
  month: "short",
  day: "numeric",
});

const CENTRAL_HOUR = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago",
  hour: "numeric",
  timeZoneName: "short",
});

function dayDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

export function formatCount(n: number): string {
  return NUMBER.format(n);
}

// "Dec 12"
export function formatShortDay(date: string): string {
  return SHORT_DAY.format(dayDate(date));
}

// "Dec 12, 2026"
export function formatLongDay(date: string): string {
  return LONG_DAY.format(dayDate(date));
}

// "Dec 12 (UTC): 512"
export function tooltipText(day: DayCount): string {
  return `${formatShortDay(day.date)} (UTC): ${formatCount(day.count)}`;
}

export function isWarn(count: number, cap: number): boolean {
  return count >= WARN_SHARE * cap;
}

// Share of the cap for a progress bar, 0 to 100. Counts past the cap (requests
// turned away still count) fill the bar and stop there.
export function capPercent(count: number, cap: number): number {
  if (cap <= 0) return 100;
  return Math.min(100, Math.max(0, (count / cap) * 100));
}

// The cap line is drawn only when some day reaches WARN_SHARE of the cap.
export function showCapLine(days: readonly DayCount[], cap: number): boolean {
  return days.some((d) => isWarn(d.count, cap));
}

// About one label a week, counted back from the newest day so today is labeled.
export function tickDates(days: readonly DayCount[], every = 7): string[] {
  const ticks: string[] = [];
  for (let i = days.length - 1; i >= 0; i -= every) ticks.push(days[i].date);
  return ticks.reverse();
}

// When today's UTC day ends, in Central time, from the date itself:
// "6 PM CST" in winter, "7 PM CDT" in summer.
export function resetTimeCentral(now: Date): string {
  const nextMidnight = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
  );
  return CENTRAL_HOUR.format(nextMidnight);
}
