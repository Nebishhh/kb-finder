import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as healthRoute } from "@/app/api/health/route";
import { DatabaseConfigError } from "@/lib/db";
import {
  handleHealth,
  HEALTH_TIMEOUT_MS,
  isAuthorized,
  type PingFn,
} from "@/lib/health/handler";
import { HEALTH_SQL, HealthPingError, ping } from "@/lib/health/ping";

// Offline. The pool is a fake: no test connects to a database. Every secret
// below is a test value. tests/web/setup.ts clears CRON_SECRET before each test.

const fakePool = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getPool: () => fakePool,
}));

const ROOT = process.cwd();
const SECRET = "test-cron-secret-0123456789abcdef";
const URL_ = "http://localhost/api/health";
// Strings that must never reach a response body or a log line.
const LEAKS = ["db.example.invalid", "hunter2-test-password", "select 1", "relation"];

function req(authorization?: string): Request {
  const headers = new Headers();
  if (authorization !== undefined) headers.set("authorization", authorization);
  return new Request(URL_, { method: "GET", headers });
}

function okPing() {
  return vi.fn<PingFn>(async () => {});
}

function leakyError(code?: string): Error {
  const err = new Error(
    "connect to db.example.invalid as hunter2-test-password failed: select 1 relation",
  );
  if (code !== undefined) Object.assign(err, { code });
  return err;
}

let errors: ReturnType<typeof vi.spyOn>;
let logs: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
  logs = vi.spyOn(console, "log").mockImplementation(() => {});
  fakePool.query.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function loggedText(): string {
  return [...errors.mock.calls, ...logs.mock.calls].flat().map(String).join("\n");
}

async function expectNoLeak(response: Response): Promise<void> {
  const body = await response.text();
  for (const leak of LEAKS) {
    expect(body).not.toContain(leak);
    expect(loggedText()).not.toContain(leak);
  }
}

describe("handleHealth", () => {
  it("correct secret: 200 {ok: true}, one ping, nothing logged", async () => {
    const p = okPing();
    const response = await handleHealth(req(`Bearer ${SECRET}`), { ping: p, secret: SECRET });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(p).toHaveBeenCalledTimes(1);
    expect(errors).not.toHaveBeenCalled();
    expect(logs).not.toHaveBeenCalled();
  });

  it("missing Authorization header: 401, no ping", async () => {
    const p = okPing();
    const response = await handleHealth(req(), { ping: p, secret: SECRET });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Unauthorized" });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(p).not.toHaveBeenCalled();
  });

  it.each([
    ["wrong value", "Bearer test-cron-secret-0123456789abcdeX"],
    ["shorter", "Bearer test-cron-secret"],
    ["longer", `Bearer ${SECRET}x`],
    ["no scheme", SECRET],
    ["lowercase scheme", `bearer ${SECRET}`],
    ["other scheme", `Basic ${SECRET}`],
    // Leading and trailing whitespace is stripped by Headers itself.
    ["double space", `Bearer  ${SECRET}`],
    ["empty bearer", "Bearer "],
    ["empty header", ""],
  ])("wrong secret (%s): 401, no ping", async (_name, header) => {
    const p = okPing();
    const response = await handleHealth(req(header), { ping: p, secret: SECRET });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Unauthorized" });
    expect(p).not.toHaveBeenCalled();
  });

  it.each([
    ["unset", undefined],
    ["empty", ""],
    ["blank", "   "],
  ])("CRON_SECRET %s: always 401, no ping, fixed config log", async (_name, secret) => {
    for (const header of [undefined, "Bearer ", "Bearer undefined", `Bearer ${SECRET}`, "Bearer    "]) {
      const p = okPing();
      const response = await handleHealth(req(header), { ping: p, secret });
      expect(response.status).toBe(401);
      expect(p).not.toHaveBeenCalled();
    }
    for (const call of errors.mock.calls) {
      expect(call).toEqual(["health config error: CRON_SECRET missing"]);
    }
  });

  it("DB error: 503 {ok: false}, fixed log, no details leaked", async () => {
    const p = vi.fn<PingFn>(async () => {
      throw leakyError("ECONNREFUSED");
    });
    const response = await handleHealth(req(`Bearer ${SECRET}`), { ping: p, secret: SECRET });
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.clone().json()).toEqual({ ok: false });
    expect(errors.mock.calls).toEqual([["health failed: Error ECONNREFUSED"]]);
    await expectNoLeak(response);
  });

  it("DB error with an unsafe code: the code is not logged", async () => {
    const p = vi.fn<PingFn>(async () => {
      throw leakyError("hunter2-test-password");
    });
    const response = await handleHealth(req(`Bearer ${SECRET}`), { ping: p, secret: SECRET });
    expect(response.status).toBe(503);
    expect(errors.mock.calls).toEqual([["health failed: Error -"]]);
    await expectNoLeak(response);
  });

  it("ping that throws synchronously (pool config error): 503, no leak", async () => {
    const p = vi.fn<PingFn>(() => {
      throw new DatabaseConfigError("DB_CA_MISSING");
    });
    const response = await handleHealth(req(`Bearer ${SECRET}`), { ping: p, secret: SECRET });
    expect(response.status).toBe(503);
    expect(await response.clone().json()).toEqual({ ok: false });
    expect(errors.mock.calls).toEqual([["health failed: DatabaseConfigError DB_CA_MISSING"]]);
    await expectNoLeak(response);
  });

  it("ping timeout: 503 {ok: false} at 5 s, not before, no leak", async () => {
    vi.useFakeTimers();
    expect(HEALTH_TIMEOUT_MS).toBe(5000);
    // Never settles, like a paused database or an exhausted pool.
    const p = vi.fn<PingFn>(() => new Promise<void>(() => {}));
    let settled: Response | undefined;
    const pending = handleHealth(req(`Bearer ${SECRET}`), { ping: p, secret: SECRET }).then(
      (r) => (settled = r),
    );

    await vi.advanceTimersByTimeAsync(HEALTH_TIMEOUT_MS - 1);
    expect(settled).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    const response = await pending;

    expect(response.status).toBe(503);
    expect(await response.clone().json()).toEqual({ ok: false });
    expect(errors.mock.calls).toEqual([["health failed: HealthTimeoutError HEALTH_TIMEOUT"]]);
    await expectNoLeak(response);
  });

  it("a ping that fails after the timeout does not change the answer", async () => {
    vi.useFakeTimers();
    let fail: (err: Error) => void = () => {};
    const p = vi.fn<PingFn>(() => new Promise<void>((_, reject) => (fail = reject)));
    const pending = handleHealth(req(`Bearer ${SECRET}`), {
      ping: p,
      secret: SECRET,
      timeoutMs: 10,
    });
    await vi.advanceTimersByTimeAsync(10);
    const response = await pending;
    fail(leakyError("ECONNRESET"));
    await vi.advanceTimersByTimeAsync(0);
    expect(response.status).toBe(503);
    expect(errors.mock.calls).toEqual([["health failed: HealthTimeoutError HEALTH_TIMEOUT"]]);
  });
});

describe("isAuthorized", () => {
  it("accepts only exactly Bearer <secret>", () => {
    expect(isAuthorized(`Bearer ${SECRET}`, SECRET)).toBe(true);
    expect(isAuthorized(null, SECRET)).toBe(false);
    expect(isAuthorized(`Bearer ${SECRET}`, undefined)).toBe(false);
    expect(isAuthorized("Bearer ", "")).toBe(false);
    expect(isAuthorized("Bearer  ", " ")).toBe(false);
  });
});

describe("ping", () => {
  it("runs select 1, with no parameters, on the shared pool", async () => {
    fakePool.query.mockResolvedValue({ rows: [{ ok: 1 }] });
    await ping();
    expect(fakePool.query).toHaveBeenCalledTimes(1);
    expect(fakePool.query).toHaveBeenCalledWith(HEALTH_SQL);
    expect(HEALTH_SQL).toBe("select 1 as ok");
  });

  it.each([
    ["no rows", []],
    ["two rows", [{ ok: 1 }, { ok: 1 }]],
    ["wrong value", [{ ok: 2 }]],
    ["string value", [{ ok: "1" }]],
  ])("rejects a bad result (%s)", async (_name, rows) => {
    fakePool.query.mockResolvedValue({ rows });
    await expect(ping()).rejects.toBeInstanceOf(HealthPingError);
  });
});

describe("GET /api/health route", () => {
  it("correct secret: 200 {ok: true} through the real ping", async () => {
    process.env.CRON_SECRET = SECRET;
    fakePool.query.mockResolvedValue({ rows: [{ ok: 1 }] });
    const response = await healthRoute(req(`Bearer ${SECRET}`));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(fakePool.query).toHaveBeenCalledTimes(1);
  });

  it("wrong secret: 401, the pool is never touched", async () => {
    process.env.CRON_SECRET = SECRET;
    const response = await healthRoute(req("Bearer nope"));
    expect(response.status).toBe(401);
    expect(fakePool.query).not.toHaveBeenCalled();
  });

  it("CRON_SECRET unset: 401 even for an empty bearer, the pool is never touched", async () => {
    const response = await healthRoute(req("Bearer "));
    expect(response.status).toBe(401);
    expect(fakePool.query).not.toHaveBeenCalled();
  });

  it("DB error: 503 {ok: false}, no details leaked", async () => {
    process.env.CRON_SECRET = SECRET;
    fakePool.query.mockRejectedValue(leakyError("57P01"));
    const response = await healthRoute(req(`Bearer ${SECRET}`));
    expect(response.status).toBe(503);
    expect(await response.clone().json()).toEqual({ ok: false });
    expect(errors.mock.calls).toEqual([["health failed: Error 57P01"]]);
    await expectNoLeak(response);
  });

  it("exports only GET", async () => {
    const route = await import("@/app/api/health/route");
    expect(Object.keys(route).sort()).toEqual(["GET", "dynamic", "runtime"]);
    expect(route.runtime).toBe("nodejs");
    expect(route.dynamic).toBe("force-dynamic");
  });
});

describe("health static checks", () => {
  function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) return sourceFiles(full);
      return /\.(ts|tsx|js|mjs|cjs)$/.test(name) ? [full] : [];
    });
  }
  const files = [
    ...sourceFiles(join(ROOT, "app")),
    ...sourceFiles(join(ROOT, "lib")),
    join(ROOT, "proxy.ts"),
    join(ROOT, "next.config.ts"),
  ];
  const HEALTH_FILES = [
    join(ROOT, "app", "api", "health", "route.ts"),
    join(ROOT, "lib", "health", "handler.ts"),
    join(ROOT, "lib", "health", "ping.ts"),
  ];

  it("CRON_SECRET is read from the environment only in the health route", () => {
    const readers = files.filter((f) => /process\.env(\.CRON_SECRET|\[["']CRON_SECRET)/.test(readFileSync(f, "utf8")));
    expect(readers).toEqual([join(ROOT, "app", "api", "health", "route.ts")]);
    for (const file of HEALTH_FILES.slice(1)) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(/process\.env/);
    }
  });

  it("health code imports no search, limit, gate, embedding or OpenAI code", () => {
    for (const file of HEALTH_FILES) {
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toMatch(/from\s+["'][^"']*(lib\/(search|limits|gate|embeddings)|openai)/i);
      expect(text, file).not.toMatch(/request\.(json|text|body|arrayBuffer|formData)/);
    }
    expect(readFileSync(join(ROOT, "lib", "health", "ping.ts"), "utf8").startsWith('import "server-only";')).toBe(true);
  });

  it(".env.example names CRON_SECRET without a value", () => {
    const lines = readFileSync(join(ROOT, ".env.example"), "utf8").split(/\r?\n/);
    expect(lines.some((l) => l.includes("CRON_SECRET"))).toBe(true);
    expect(lines.some((l) => /^\s*#?\s*CRON_SECRET\s*=/.test(l))).toBe(false);
  });

  it("vercel.json has exactly one daily cron, on /api/health", () => {
    const config = JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8"));
    expect(config).toEqual({ crons: [{ path: "/api/health", schedule: "0 12 * * *" }] });
  });
});
