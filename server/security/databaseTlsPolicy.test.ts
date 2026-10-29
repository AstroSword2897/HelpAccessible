/**
 * B4: production connects to PostgreSQL only with TLS that verifies the certificate chain and the hostname.
 * Nothing is exempt for looking local; same-machine proxies opt in explicitly, and plaintext is for local runs
 * on this machine only. Production detection runs through the real isProductionRuntime (AUXEL_ENV, NODE_ENV).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { logger } from "../log";
import { assertDatabaseTlsPolicy, DatabaseTlsPolicyError } from "./databaseTlsPolicy";

const USER = "fixture-user";
const PASSWORD = "s3cret-pw";
const HOST = "db.internal.example";
const DB = "fixture_db";
const remote = (query: string) => `postgresql://${USER}:${PASSWORD}@${HOST}:5432/${DB}${query}`;

/** Every variable the policy reads, cleared so the host environment cannot leak into a case. */
const POLICY_VARS = ["AUXEL_ENV", "DEPLOYMENT_ENVIRONMENT", "DATABASE_TLS_POLICY", "NODE_TLS_REJECT_UNAUTHORIZED", "DATABASE_URL"];

function inProduction(url: string | undefined, extra: Record<string, string> = {}) {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("DATABASE_URL", url);
  for (const [k, v] of Object.entries(extra)) vi.stubEnv(k, v);
}

function refusal(): DatabaseTlsPolicyError {
  try {
    assertDatabaseTlsPolicy();
  } catch (err) {
    expect(err).toBeInstanceOf(DatabaseTlsPolicyError);
    return err as DatabaseTlsPolicyError;
  }
  throw new Error("expected the policy to refuse startup");
}

beforeEach(() => {
  for (const name of POLICY_VARS) vi.stubEnv(name, undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("when the policy applies (isProductionRuntime)", () => {
  it("does nothing outside production, even for a plaintext remote database", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("DATABASE_URL", remote(""));
    expect(() => assertDatabaseTlsPolicy()).not.toThrow();
  });

  it.each([
    ["AUXEL_ENV=production overrides NODE_ENV=test", { NODE_ENV: "test", AUXEL_ENV: "production" }],
    ["NODE_ENV=production with AUXEL_ENV=staging", { NODE_ENV: "production", AUXEL_ENV: "staging" }],
  ])("applies when %s", (_label, env) => {
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    vi.stubEnv("DATABASE_URL", remote(""));
    expect(refusal().message).toMatch(/sslmode=verify-full/);
  });

  it("leaves a missing DATABASE_URL to the storage policy (assertStoragePolicy)", () => {
    inProduction(undefined);
    expect(() => assertDatabaseTlsPolicy()).not.toThrow();
  });
});

describe("TLS mode", () => {
  it.each(["?sslmode=verify-full", "?sslmode=verify-full&sslrootcert=/ca.pem"])("accepts a remote database with %s", (q) => {
    inProduction(remote(q));
    expect(() => assertDatabaseTlsPolicy()).not.toThrow();
  });

  it.each(["", "?sslmode=disable", "?sslmode=allow", "?sslmode=prefer", "?sslmode=no-verify", "?sslmode=require", "?sslmode=VERIFY-FULL"])(
    "refuses a remote database with '%s'",
    (q) => {
      inProduction(remote(q));
      expect(refusal().message).toMatch(/sslmode=verify-full/);
    },
  );

  it.each(["?sslmode=verify-ca", "?sslmode=require&sslrootcert=/ca.pem"])(
    "rejects remote databases without full server verification: %s",
    (query) => {
      inProduction(remote(query));
      expect(() => assertDatabaseTlsPolicy()).toThrow();
    },
  );

  it("rejects conflicting duplicate sslmode parameters", () => {
    inProduction(remote("?sslmode=verify-full&sslmode=disable"));
    expect(() => assertDatabaseTlsPolicy()).toThrow();
  });

  it.each(["10.0.0.5", "[2001:db8::5]", "127.0.0.1"])(
    "refuses an IP-address host even with verify-full (the driver checks the certificate against 'localhost'): %s",
    (ip) => {
      inProduction(`postgresql://u:p@${ip}:5432/auxel?sslmode=verify-full`);
      expect(refusal().message).toMatch(/IP address/);
    },
  );

  it("refuses when NODE_TLS_REJECT_UNAUTHORIZED=0 would turn certificate checks off", () => {
    inProduction(remote("?sslmode=verify-full"), { NODE_TLS_REJECT_UNAUTHORIZED: "0" });
    expect(refusal().message).toMatch(/NODE_TLS_REJECT_UNAUTHORIZED/);
  });
});

describe("effective host, as pg-connection-string reads it", () => {
  it("a host parameter overrides the hostname: localhost?host=<remote> is remote", () => {
    inProduction(`postgresql://u:p@localhost:5432/auxel?host=${HOST}`, { DATABASE_TLS_POLICY: "local-proxy" });
    expect(refusal().message).toMatch(/sslmode=verify-full/);
  });

  it("an empty host parameter is ignored (the driver uses the hostname)", () => {
    inProduction(remote("?host=&sslmode=verify-full"));
    expect(() => assertDatabaseTlsPolicy()).not.toThrow();
  });

  it("a duplicate host parameter is refused", () => {
    inProduction(remote("?sslmode=verify-full&host=/var/run/postgresql&host=db.other.example"), { DATABASE_TLS_POLICY: "local-proxy" });
    expect(refusal().message).toMatch(/host more than once/);
  });

  it("a URL that names no host is refused (the driver would fall back to PGHOST)", () => {
    inProduction("postgresql:///auxel?sslmode=verify-full");
    expect(refusal().message).toMatch(/names no database host/);
  });

  it.each([
    "not a url at all",
    "socket:/var/run/postgresql?db=auxel",
    "/var/run/postgresql auxel",
    "mysql://db.example/auxel?sslmode=verify-full",
    "postgresql://u:p@/auxel",
  ])("fails closed on a URL it cannot read as postgres: %s", (url) => {
    inProduction(url);
    expect(refusal().message).toMatch(/DATABASE_URL/);
  });
});

const LOCAL = [
  "postgresql://u:p@localhost:5432/auxel",
  "postgresql://u:p@127.0.0.1:5432/auxel",
  "postgresql://u:p@[::1]:5432/auxel",
  "postgresql://u:p@localhost/auxel?host=/var/run/postgresql",
  "postgresql://u:p@%2Fvar%2Frun%2Fpostgresql/auxel",
];

describe("same-machine targets", () => {
  it.each(LOCAL)("are not assumed safe: refused without TLS and without an opt-in: %s", (url) => {
    inProduction(url);
    expect(refusal().message).toMatch(/sslmode=verify-full/);
  });

  it.each(LOCAL)("DATABASE_TLS_POLICY=local-proxy accepts a same-machine proxy, even when deployed: %s", (url) => {
    const info = vi.spyOn(logger, "info");
    inProduction(url, { DATABASE_TLS_POLICY: "local-proxy", AUXEL_ENV: "production" });
    expect(() => assertDatabaseTlsPolicy()).not.toThrow();
    expect(info).toHaveBeenCalledWith(
      expect.objectContaining({ event_type: "database_tls_policy_exception", mode: "local-proxy" }),
      expect.any(String),
    );
  });

  it("local-proxy never excuses a remote database", () => {
    inProduction(remote(""), { DATABASE_TLS_POLICY: "local-proxy" });
    expect(refusal().message).toMatch(/sslmode=verify-full/);
  });
});

describe("DATABASE_TLS_POLICY=allow-plaintext (local runs and drills)", () => {
  it.each(["", "local", "ci"])("allows a database on this machine when no marker names a deployment (marker '%s')", (marker) => {
    const warn = vi.spyOn(logger, "warn");
    inProduction("postgresql://u:p@localhost:5432/auxel_drill", { DATABASE_TLS_POLICY: "allow-plaintext", DEPLOYMENT_ENVIRONMENT: marker });
    expect(() => assertDatabaseTlsPolicy()).not.toThrow();
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ event_type: "database_tls_policy_exception", mode: "allow-plaintext", target: "loopback" }),
      expect.any(String),
    );
  });

  it.each([
    ["AUXEL_ENV", "production"],
    ["DEPLOYMENT_ENVIRONMENT", "staging"],
    ["DEPLOYMENT_ENVIRONMENT", "prod"],
  ])("is refused when %s=%s marks a deployment", (name, value) => {
    inProduction("postgresql://u:p@localhost:5432/auxel", { DATABASE_TLS_POLICY: "allow-plaintext", [name]: value });
    expect(refusal().message).toMatch(/marked as a deployment/);
  });

  it.each([remote(""), "postgresql://u:p@host.docker.internal:5432/auxel"])("never allows plaintext to a host off this machine: %s", (url) => {
    inProduction(url, { DATABASE_TLS_POLICY: "allow-plaintext" });
    expect(refusal().message).toMatch(/sslmode=verify-full/);
  });

  it.each(["1", "true", "local", "LOCAL-PROXY", "allow_plaintext"])("other values (%s) grant nothing", (value) => {
    inProduction("postgresql://u:p@localhost:5432/auxel", { DATABASE_TLS_POLICY: value });
    expect(refusal().message).toMatch(/sslmode=verify-full/);
  });
});

describe("no secret or connection detail leaves the policy", () => {
  const leaked = (text: string) => [USER, PASSWORD, HOST, DB, remote("")].filter((s) => text.includes(s));

  it.each(["", "?sslmode=require", "?sslmode=verify-full&sslmode=disable", `?sslmode=${PASSWORD}`])(
    "the refusal and its log carry no user, password, host, database or URL: '%s'",
    (q) => {
      const error = vi.spyOn(logger, "error");
      inProduction(remote(q));
      expect(leaked(refusal().message)).toEqual([]);
      expect(leaked(JSON.stringify(error.mock.calls))).toEqual([]);
    },
  );

  it("an unexpected error while checking refuses startup as DatabaseTlsPolicyError, logged without the URL", () => {
    const error = vi.spyOn(logger, "error");
    inProduction(remote("?sslmode=verify-full"));
    const realURL = globalThis.URL;
    globalThis.URL = class extends realURL {
      get searchParams(): URLSearchParams {
        throw new RangeError(`unexpected ${PASSWORD}`);
      }
    } as typeof URL;
    try {
      expect(refusal().message).toMatch(/could not be checked/);
    } finally {
      globalThis.URL = realURL;
    }
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ event_type: "database_tls_policy_check_failed", errorType: "RangeError" }),
      expect.any(String),
    );
    expect(leaked(JSON.stringify(error.mock.calls))).toEqual([]);
  });

  it("logs no exception when TLS is verified (nothing was excused)", () => {
    const warn = vi.spyOn(logger, "warn");
    const info = vi.spyOn(logger, "info");
    inProduction(remote("?sslmode=verify-full"));
    assertDatabaseTlsPolicy();
    const events = [...warn.mock.calls, ...info.mock.calls].map(([o]) => (o as { event_type?: string }).event_type);
    expect(events).not.toContain("database_tls_policy_exception");
  });
});
