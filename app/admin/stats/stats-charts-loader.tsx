"use client";

import dynamic from "next/dynamic";

import type { StatsChartProps } from "./stats-charts";
import styles from "./admin-stats.module.css";

// Recharts loads only in the browser and only on this page: ssr false keeps it
// out of the server bundle, and next/dynamic puts it in its own chunk, away
// from the search and gate pages. The placeholder keeps the chart's height so
// nothing jumps when it arrives; without JavaScript the table below still has
// every number.
const StatsChart = dynamic(() => import("./stats-charts"), {
  ssr: false,
  loading: () => <div className={styles["admin-chart"]} aria-hidden="true" />,
});

export default function StatsChartLoader(props: StatsChartProps) {
  return <StatsChart {...props} />;
}
