import { NextResponse, type NextRequest } from "next/server";

import { checkGate, gateEnvFrom } from "@/lib/gate/cookie";

// Optimistic gate for page requests only: no valid kbf_gate cookie, or a gate
// that is not configured, redirects to /gate (which shows the config error).
// /api/search re-checks the cookie itself and is the real boundary.
export function proxy(request: NextRequest): NextResponse {
  const result = checkGate(
    request.headers.get("cookie"),
    gateEnvFrom(process.env),
    Date.now(),
  );
  if (result === "open") return NextResponse.next();
  return NextResponse.redirect(new URL("/gate", request.url));
}

// Must stay a constant (Next reads it at build time). /api/search is excluded so
// proxy never buffers a search body; /api/gate and /gate so login can happen;
// /api/health so the cron ping never hits the gate (the route checks
// CRON_SECRET itself); _vercel so Vercel Web Analytics' same-origin script
// and its page views work on /gate before sign-in (nothing of ours lives
// there); _next/static and _next/image so assets load; favicon.ico and
// icon.svg so the static icons load, including on /gate. Each exclusion is a
// whole path segment, so e.g. /gateway, /icon.svgx, /api/healthx and
// /_vercelx are still gated. Paths under an
// exclusion (e.g. /icon.svg/x, like /favicon.ico/x) are excluded on purpose;
// no route serves them, so they 404.
export const config = {
  matcher: [
    "/((?!(?:api/search|api/gate|api/health|gate|_vercel|_next/static|_next/image|favicon\\.ico|icon\\.svg)(?:/|$)).*)",
  ],
};
