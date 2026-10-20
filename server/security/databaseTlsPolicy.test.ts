/**
 * B4: production runs in the cloud; its database connection must name the host and use TLS with full server
 * verification. Nothing is exempt for looking local; same-machine proxies and local runs opt out explicitly.
 */
import { afterEach, describe, expect, it } from "vitest";
import { assertDatabaseTlsPolicy, DatabaseTlsPolicyError } from "./databaseTlsPolicy";

const remote = (query: string) => `postgresql://auxel:s3cret-pw@db.internal.example:5432/auxel${query}`;

describe("assertDatabaseTlsPolicy (B4)", () => {
  const prev = { ...process.env };
  afterEach(() => {
    process.env = { ...prev };
  });
  const inProduction = (url: string | undefined) => {
    process.env.NODE_ENV = "production";
    if (url === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = url;
  };

  it("does nothing outside production", () => {
    process.env.NODE_ENV = "test";
    process.env.DATABASE_URL = remote("");
    expect(() => assertDatabaseTlsPolicy()).not.toThrow();
  });

  it("does nothing without a database", () => {
    inProduction(undefined);
    expect(() => assertDatabaseTlsPolicy()).not.toThrow();
  });

  it.each(["?sslmode=verify-full", "?sslmode=verify-full&sslrootcert=/ca.pem"])(
    "accepts a remote database with full server verification: %s",
    (query) => {
      inProduction(remote(query));
      expect(() => assertDatabaseTlsPolicy()).not.toThrow();
    },
  );

  it.each([
    "",
    "?sslmode=disable",
    "?sslmode=allow",
    "?sslmode=prefer",
    "?sslmode=no-verify",
    "?sslmode=require",
    "?sslmode=require&uselibpqcompat=true",
  ])("refuses a remote database with '%s'", (query) => {
    inProduction(remote(query));
    expect(() => assertDatabaseTlsPolicy()).toThrow(/sslmode=verify-full/);
  });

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

  it("rejects a duplicate host parameter that could hide a remote host behind a local socket", () => {
    inProduction(remote("?sslmode=verify-full&host=/var/run/postgresql&host=db.other.example"));
    expect(() => assertDatabaseTlsPolicy()).toThrow(/host more than once/);
  });

  const LOCAL = [
    "postgresql://auxel:pw@localhost:5432/auxel",
    "postgresql://auxel:pw@127.0.0.1:5432/auxel",
    "postgresql://auxel:pw@[::1]:5432/auxel",
    "postgresql:///auxel?host=/var/run/postgresql",
  ];

  it.each(LOCAL)("does not assume a local-looking database is safe: refuses it without TLS: %s", (url) => {
    inProduction(url);
    expect(() => assertDatabaseTlsPolicy()).toThrow(/sslmode=verify-full/);
  });

  it.each(LOCAL)("accepts a local database proxy only when declared (DATABASE_TLS_POLICY=local-proxy): %s", (url) => {
    inProduction(url);
    process.env.DATABASE_TLS_POLICY = "local-proxy";
    expect(() => assertDatabaseTlsPolicy()).not.toThrow();
  });

  it("local-proxy never excuses a remote database", () => {
    inProduction(remote(""));
    process.env.DATABASE_TLS_POLICY = "local-proxy";
    expect(() => assertDatabaseTlsPolicy()).toThrow(/sslmode=verify-full/);
  });

  it("a host query parameter overrides the hostname: localhost?host=<remote> is remote", () => {
    inProduction("postgresql://auxel:pw@localhost:5432/auxel?host=db.internal.example");
    process.env.DATABASE_TLS_POLICY = "local-proxy";
    expect(() => assertDatabaseTlsPolicy()).toThrow(/sslmode=verify-full/);
  });

  it("refuses a URL that names no host (the driver would fall back to PGHOST)", () => {
    inProduction("postgresql:///auxel?sslmode=verify-full");
    expect(() => assertDatabaseTlsPolicy()).toThrow(/names no database host/);
  });

  it.each(["not a url at all", "postgresql://auxel:pw@/auxel", "mysql://db.example/auxel?sslmode=require"])(
    "refuses a URL it cannot read as postgres (fails closed): %s",
    (url) => {
      inProduction(url);
      expect(() => assertDatabaseTlsPolicy()).toThrow(/DATABASE_URL/);
    },
  );

  it("an explicit local-run opt-out (DATABASE_TLS_POLICY=allow-plaintext) lets a non-TLS database start, and only that value does", () => {
    inProduction("postgresql://auxel:pw@host.docker.internal:5432/auxel");
    process.env.DATABASE_TLS_POLICY = "allow-plaintext";
    expect(() => assertDatabaseTlsPolicy()).not.toThrow();
    for (const other of ["1", "true", "local", "LOCAL-PROXY "]) {
      process.env.DATABASE_TLS_POLICY = other;
      expect(() => assertDatabaseTlsPolicy()).toThrow(/sslmode/);
    }
  });

  it.each(["", "?sslmode=verify-full&sslmode=disable"])("never puts the password in the message: '%s'", (query) => {
    inProduction(remote(query));
    expect(() => assertDatabaseTlsPolicy()).toThrow();
    try {
      assertDatabaseTlsPolicy();
    } catch (err) {
      expect(String(err)).not.toContain("s3cret-pw");
    }
  });

  it("fails closed on an unexpected error while checking, without the URL in the message", () => {
    inProduction(remote("?sslmode=verify-full"));
    const realURL = globalThis.URL;
    globalThis.URL = class extends realURL {
      get searchParams(): URLSearchParams {
        throw new RangeError("unexpected");
      }
    } as typeof URL;
    try {
      expect(() => assertDatabaseTlsPolicy()).toThrow(DatabaseTlsPolicyError);
      expect(() => assertDatabaseTlsPolicy()).toThrow(/could not be checked/);
    } finally {
      globalThis.URL = realURL;
    }
  });
});
