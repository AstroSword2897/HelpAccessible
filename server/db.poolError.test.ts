/** @vitest-environment node */
// Audit 2026-12-02 (P1): when Postgres ends an idle pooled connection (57P01 on a restart, failover or
// pg_terminate_backend), pg emits "error" on the pool. With no listener that error is unhandled and the whole
// server process exits. Observed locally: the dev server died with "terminating connection due to administrator
// command". The pool must log it and keep running; it already discards the broken client.
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.restoreAllMocks();
});

describe("server/db pool: an idle-connection error does not crash the process", () => {
  it("handles the pool's error event and logs the code, never the connection string", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://secret-user:secret-pass@127.0.0.1:1/nowhere");
    const { logger } = await import("./log");
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined as never);
    const { pool } = await import("./db");
    const err = Object.assign(new Error("terminating connection due to administrator command"), { code: "57P01" });

    expect(() => pool!.emit("error", err)).not.toThrow();
    expect(warn).toHaveBeenCalledWith(expect.objectContaining({ event_type: "db_pool_idle_client_error", code: "57P01" }), expect.any(String));
    expect(JSON.stringify(warn.mock.calls)).not.toContain("secret-pass");
    await pool!.end();
  });
});
