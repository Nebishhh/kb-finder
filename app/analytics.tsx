"use client";

import { inject } from "@vercel/analytics";
import { useEffect } from "react";

import { startAnalytics } from "@/lib/analytics/start";

// Rendered by the root layout only when analyticsEnabled() is true. Adds
// Vercel's same-origin script (/_vercel/insights/script.js) once, on the
// client; renders nothing.
export default function Analytics() {
  useEffect(() => {
    startAnalytics(inject);
  }, []);
  return null;
}
