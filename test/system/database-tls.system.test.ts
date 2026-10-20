/**
 * B4 driver-level proof: the app's real pool (server/db.ts) with the policy's required URL verifies the server
 * certificate chain and hostname, and nothing else in the configuration can weaken that.
 *
 * Needs the TLS-only PostgreSQL servers started by scripts/drill-db-tls.sh:
 * - DB_TLS_DRILL_PORT: certificate for DNS "localhost" from DB_TLS_DRILL_CA;
 * - DB_TLS_DRILL_MISMATCH_PORT: certificate from the same CA for another name only;
 * - DB_TLS_DRILL_OTHER_CA: an unrelated CA.
 * Skipped (reported as skipped) without them.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import pg from "pg";

const port = process.env.DB_TLS_DRILL_PORT;
const ca = process.env.DB_TLS_DRILL_CA;
const otherCa = process.env.DB_TLS_DRILL_OTHER_CA;
const mismatchPort = process.env.DB_TLS_DRILL_MISMATCH_PORT;
const enabled = Boolean(port && mismatchPort && ca && otherCa);
const url = (host: string, rootCert: string | undefined, onPort = port) =>
  `postgresql://auxel_tls@${host}:${onPort}/postgres?sslmode=verify-full&sslrootcert=${encodeURIComponent(rootCert ?? "")}`;

/** Connects through server/db.ts exactly as the app does, with DATABASE_URL set first. */
async function appPoolQuery(databaseUrl: string, extraEnv: Record<string, string> = {}) {
  vi.resetModules();
  vi.stubEnv("DATABASE_URL", databaseUrl);
  for (const [k, v] of Object.entries(extraEnv)) vi.stubEnv(k, v);
  const { pool } = await import("../../server/db");
  try {
    const { rows } = await pool!.query("SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()");
    return rows[0] as { ssl: boolean };
  } finally {
    await pool!.end();
  }
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe.skipIf(!enabled)("PostgreSQL TLS through the app's pool (B4, driver level)", () => {
  it("connects with a trusted certificate whose name matches the host, and the session is TLS", async () => {
    expect(await appPoolQuery(url("localhost", ca))).toEqual({ ssl: true });
  });

  it("the policy accepts exactly that URL in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATABASE_URL", url("localhost", ca));
    const { assertDatabaseTlsPolicy } = await import("../../server/security/databaseTlsPolicy");
    expect(() => assertDatabaseTlsPolicy()).not.toThrow();
  });

  it("refuses a certificate from an untrusted CA", async () => {
    await expect(appPoolQuery(url("localhost", otherCa))).rejects.toThrow(/self[- ]signed|unable to (get|verify)|certificate/i);
  });

  it("refuses a valid chain whose certificate does not name the host", async () => {
    await expect(appPoolQuery(url("localhost", ca, mismatchPort))).rejects.toThrow(/altnames|does not match|ERR_TLS_CERT_ALTNAME_INVALID/i);
  });

  it("an IP-address host is not verified by the driver (checked against 'localhost'), so the policy refuses it", async () => {
    // The certificate names only "localhost", yet pg accepts it for 127.0.0.1: no servername is sent for an IP.
    // If a pg upgrade starts verifying IP hosts, this fails and the policy's IP refusal can be revisited.
    expect(await appPoolQuery(url("127.0.0.1", ca))).toEqual({ ssl: true });
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATABASE_URL", url("127.0.0.1", ca));
    const { assertDatabaseTlsPolicy } = await import("../../server/security/databaseTlsPolicy");
    expect(() => assertDatabaseTlsPolicy()).toThrow(/IP address/);
  });

  it("PGSSLMODE in the environment cannot weaken a URL that sets sslmode", async () => {
    await expect(appPoolQuery(url("localhost", otherCa), { PGSSLMODE: "no-verify" })).rejects.toThrow(/certificate|self[- ]signed|unable/i);
    expect(await appPoolQuery(url("localhost", ca), { PGSSLMODE: "disable" })).toEqual({ ssl: true });
  });

  it("programmatic ssl options cannot weaken it: the connection string's settings win", async () => {
    const pool = new pg.Pool({ connectionString: url("localhost", otherCa), ssl: { rejectUnauthorized: false } });
    try {
      await expect(pool.query("SELECT 1")).rejects.toThrow(/certificate|self[- ]signed|unable/i);
    } finally {
      await pool.end();
    }
  });
});
