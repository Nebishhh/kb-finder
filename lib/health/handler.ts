import { createHash, timingSafeEqual } from "node:crypto";

import { errorSummary } from "@/lib/safe-error";

// GET /api/health: the Vercel Cron keep-alive ping (DECISIONS.md, 2026-12-13).
// One `select 1` through the kb_app pool and nothing else: no access gate, no
// failed-login or search cap, no OpenAI call, and the request body is never
// read. Nothing is logged on success. Failures log a fixed string plus
// errorSummary() only, and every body is fixed.

// Applies to this ping only; the shared pool settings are unchanged.
export const HEALTH_TIMEOUT_MS = 5000;

export type PingFn = () => Promise<void>;

export type HealthDeps = {
  ping: PingFn;
  // CRON_SECRET. Vercel Cron sends it as "Authorization: Bearer <secret>".
  secret: string | undefined;
  timeoutMs?: number;
};

export class HealthTimeoutError extends Error {
  readonly code = "HEALTH_TIMEOUT";
  constructor() {
    super("health timeout");
    this.name = "HealthTimeoutError";
  }
}

const OK_BODY = { ok: true };
const FAILED_BODY = { ok: false };
const UNAUTHORIZED_BODY = { error: "Unauthorized" };

function json(body: unknown, status: number): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

function hasSecret(secret: string | undefined): secret is string {
  return secret !== undefined && secret.trim() !== "";
}

// Exactly "Bearer <secret>". Both sides hashed first, so the comparison is
// constant-time and equal-length whatever the header's length. A missing or
// blank secret never matches anything.
export function isAuthorized(
  header: string | null,
  secret: string | undefined,
): boolean {
  if (!hasSecret(secret) || header === null) return false;
  return timingSafeEqual(sha256(header), sha256(`Bearer ${secret}`));
}

// Covers waiting for a pool connection as well as the query itself.
async function withTimeout(work: Promise<void>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new HealthTimeoutError()), ms);
  });
  try {
    await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export async function handleHealth(
  request: Request,
  deps: HealthDeps,
): Promise<Response> {
  // Fails closed: with no secret configured, nothing is authorized.
  if (!hasSecret(deps.secret)) {
    console.error("health config error: CRON_SECRET missing");
    return json(UNAUTHORIZED_BODY, 401);
  }
  if (!isAuthorized(request.headers.get("authorization"), deps.secret)) {
    return json(UNAUTHORIZED_BODY, 401);
  }

  try {
    await withTimeout(deps.ping(), deps.timeoutMs ?? HEALTH_TIMEOUT_MS);
  } catch (err) {
    console.error(`health failed: ${errorSummary(err)}`);
    return json(FAILED_BODY, 503);
  }
  return json(OK_BODY, 200);
}
