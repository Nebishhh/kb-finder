// Vercel Web Analytics (DECISIONS.md, 2026-12-13): production deploys only.
// VERCEL_ENV is set by Vercel itself. Locally, in tests and on preview
// deploys it is not exactly "production", so nothing is rendered or loaded.
export type AnalyticsEnv = { VERCEL_ENV?: string };

export function analyticsEnabled(env: AnalyticsEnv): boolean {
  return env.VERCEL_ENV === "production";
}
