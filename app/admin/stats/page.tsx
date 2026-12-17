import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import {
  capPercent,
  formatCount,
  formatLongDay,
  isWarn,
  resetTimeCentral,
} from "@/lib/admin/format";
import { loadAdminStats, STATS_DAYS, type AdminStats, type SeriesStats } from "@/lib/admin/stats";
import { checkGate, gateEnvFrom } from "@/lib/gate/cookie";
import { errorSummary } from "@/lib/safe-error";

import ThemeToggle from "../../theme-toggle";
import styles from "./admin-stats.module.css";
import StatsChartLoader from "./stats-charts-loader";

// Read per request, never cached or built ahead.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Stats · KB Finder",
  robots: { index: false, follow: false },
};

const UNAVAILABLE_TEXT = "Stats are unavailable right now.";

type CardProps = {
  id: string;
  title: string;
  series: SeriesStats;
  reset: string;
};

function StatCard({ id, title, series, reset }: CardProps) {
  const warn = isWarn(series.today, series.cap);
  const percent = capPercent(series.today, series.cap);
  return (
    <section className={styles["admin-card"]} aria-labelledby={id}>
      <h2 id={id} className={styles["admin-card-title"]}>
        {title}
      </h2>
      <p className={styles["admin-card-value"]}>
        <span className={styles["admin-card-count"]}>{formatCount(series.today)}</span>
        <span className={styles["admin-card-cap"]}> / {formatCount(series.cap)}</span>
      </p>
      <div
        className={styles["admin-meter"]}
        role="progressbar"
        aria-label={`${title}, share of the daily cap`}
        aria-valuemin={0}
        aria-valuemax={series.cap}
        aria-valuenow={Math.min(series.today, series.cap)}
        aria-valuetext={`${formatCount(series.today)} of ${formatCount(series.cap)}`}
      >
        <div
          className={`${styles["admin-meter-fill"]} ${warn ? styles["admin-meter-warn"] : ""}`}
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className={`helper ${styles["admin-card-note"]}`}>
        UTC day. Resets at {reset}.
      </p>
    </section>
  );
}

type ChartSectionProps = {
  id: string;
  title: string;
  series: SeriesStats;
  variant: "searches" | "gate";
};

function ChartSection({ id, title, series, variant }: ChartSectionProps) {
  const newestFirst = [...series.days].reverse();
  return (
    <section className={styles["admin-section"]} aria-labelledby={id}>
      <h2 id={id} className={styles["admin-section-title"]}>
        {title}
      </h2>
      <StatsChartLoader
        days={series.days}
        cap={series.cap}
        variant={variant}
        label={`${title}, bar chart of the last ${STATS_DAYS} UTC days`}
      />
      <details className={styles["admin-details"]}>
        <summary>Show daily numbers</summary>
        <table className={styles["admin-table"]}>
          <thead>
            <tr>
              <th scope="col">Date (UTC)</th>
              <th scope="col">Count</th>
            </tr>
          </thead>
          <tbody>
            {newestFirst.map((day) => (
              <tr key={day.date}>
                <td>{formatLongDay(day.date)}</td>
                <td>{formatCount(day.count)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}

// proxy.ts gates page requests; this checks the gate cookie again, like
// /api/search, and runs no query unless it is open. Outside the component, so
// the clock and the request are read once per request, not during render.
async function loadPageData(): Promise<{ stats: AdminStats | null; reset: string }> {
  const requestHeaders = await headers();
  const gate = checkGate(requestHeaders.get("cookie"), gateEnvFrom(process.env), Date.now());
  if (gate !== "open") redirect("/gate");

  let stats: AdminStats | null = null;
  try {
    stats = await loadAdminStats();
  } catch (err) {
    console.error(`admin stats failed: ${errorSummary(err)}`);
  }
  return { stats, reset: resetTimeCentral(new Date()) };
}

// Read-only usage stats. Not linked from anywhere.
export default async function AdminStatsPage() {
  const { stats, reset } = await loadPageData();

  return (
    <>
      <header className="site-header">
        <span className="brand">KB Finder</span>
        <ThemeToggle />
      </header>
      <main className="page">
        <div className="intro">
          <h1>Usage stats</h1>
          <p className="helper">
            The last {STATS_DAYS} days, by UTC day. Counts include requests turned away
            after the daily cap was hit.
          </p>
        </div>
        {stats === null ? (
          <p className={styles["admin-unavailable"]}>{UNAVAILABLE_TEXT}</p>
        ) : (
          <>
            <div className={styles["admin-cards"]}>
              <StatCard
                id="admin-card-searches"
                title="Searches today"
                series={stats.searches}
                reset={reset}
              />
              <StatCard
                id="admin-card-gate"
                title="Wrong PINs today"
                series={stats.gateFails}
                reset={reset}
              />
            </div>
            <ChartSection
              id="admin-chart-searches"
              title="Searches per day"
              series={stats.searches}
              variant="searches"
            />
            <ChartSection
              id="admin-chart-gate"
              title="Wrong PINs per day"
              series={stats.gateFails}
              variant="gate"
            />
          </>
        )}
      </main>
    </>
  );
}
