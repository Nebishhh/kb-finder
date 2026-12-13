import "server-only";

import { getPool } from "@/lib/db";

// Reads no table, so kb_app needs no grant or policy for it.
export const HEALTH_SQL = "select 1 as ok";

export class HealthPingError extends Error {
  readonly code = "HEALTH_BAD_RESULT";
  constructor() {
    super("health bad result");
    this.name = "HealthPingError";
  }
}

// The 5 s limit is the handler's (HEALTH_TIMEOUT_MS), which also covers waiting
// for a pool connection. The pool's own settings are not changed for this.
export async function ping(): Promise<void> {
  const result = await getPool().query<{ ok: unknown }>(HEALTH_SQL);
  if (result.rows.length !== 1 || result.rows[0].ok !== 1) {
    throw new HealthPingError();
  }
}
