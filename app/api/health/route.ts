import { handleHealth } from "@/lib/health/handler";
import { ping } from "@/lib/health/ping";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Vercel Cron sends GET (vercel.json). proxy.ts excludes this path.
export function GET(request: Request): Promise<Response> {
  return handleHealth(request, { ping, secret: process.env.CRON_SECRET });
}
