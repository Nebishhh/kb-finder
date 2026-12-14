import type { inject } from "@vercel/analytics";

import { beforeSend } from "@/lib/analytics/before-send";

export type InjectFn = typeof inject;

// The generic inject(), not the package's Next.js component: that one
// sends its own route and path, which beforeSend never sees, and builds the
// route from query parameters on pages without dynamic segments.
// mode is fixed to production: this only runs where analyticsEnabled() is
// true, and "auto" would load Vercel's debug script from another host in
// development. No route, path, script or endpoint overrides.
export function startAnalytics(injectFn: InjectFn): void {
  injectFn({ mode: "production", beforeSend });
}
