"use client";

import {
  Bar,
  BarChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";

import {
  formatCount,
  formatShortDay,
  showCapLine,
  tickDates,
  tooltipText,
  type DayCount,
} from "@/lib/admin/format";

import styles from "./admin-stats.module.css";

export type StatsChartProps = {
  days: DayCount[];
  cap: number;
  variant: "searches" | "gate";
  label: string;
};

function ChartTooltip({ active, payload }: TooltipContentProps) {
  const day = payload?.[0]?.payload as DayCount | undefined;
  if (!active || day === undefined) return null;
  return <div className={styles["admin-tooltip"]}>{tooltipText(day)}</div>;
}

// One bar chart, client only (loaded through stats-charts-loader.tsx). Colors,
// fonts and the cap line's look come from admin-stats.module.css, which reads
// the theme's CSS variables, so the chart follows light and dark mode.
export default function StatsChart({ days, cap, variant, label }: StatsChartProps) {
  const capLine = showCapLine(days, cap);
  const variantClass =
    variant === "searches" ? styles["admin-chart-searches"] : styles["admin-chart-gate"];
  return (
    <div className={`${styles["admin-chart"]} ${variantClass}`} role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={days} margin={{ top: 8, right: 20, bottom: 0, left: 0 }}>
          <XAxis
            dataKey="date"
            ticks={tickDates(days)}
            tickFormatter={formatShortDay}
            tickLine={false}
            interval={0}
          />
          <YAxis
            allowDecimals={false}
            tickFormatter={formatCount}
            tickLine={false}
            axisLine={false}
            width={44}
          />
          <Tooltip content={ChartTooltip} isAnimationActive={false} />
          <Bar dataKey="count" isAnimationActive={false} maxBarSize={24} />
          {capLine && (
            <ReferenceLine y={cap} ifOverflow="extendDomain" strokeDasharray="4 4" />
          )}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
