/** B4: production refuses a database connection that is not TLS with server verification. */
import { afterEach, describe, expect, it } from "vitest";
import { assertDatabaseTlsPolicy } from "./databaseTlsPolicy";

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

  it.each(["?sslmode=require", "?sslmode=verify-ca", "?sslmode=verify-full", "?sslmode=require&uselibpqcompat=true&sslrootcert=/ca.pem"])(
    "accepts a remote database with %s",
    (query) => {
      inProduction(remote(query));
      expect(() => assertDatabaseTlsPolicy()).not.toThrow();
    },
  );

  it.each(["", "?sslmode=disable", "?sslmode=allow", "?sslmode=prefer", "?sslmode=no-verify", "?sslmode=require&uselibpqcompat=true"])(
    "refuses a remote database with '%s'",
    (query) => {
      inProduction(remote(query));
      expect(() => assertDatabaseTlsPolicy()).toThrow(/sslmode=(require|verify-full)/);
    },
  );

  it.each([
    "postgresql://auxel:pw@localhost:5432/auxel",
    "postgresql://auxel:pw@127.0.0.1:5432/auxel",
    "postgresql://auxel:pw@[::1]:5432/auxel",
    "postgresql:///auxel?host=/var/run/postgresql",
  ])("accepts a database on the same machine without TLS: %s", (url) => {
    inProduction(url);
    expect(() => assertDatabaseTlsPolicy()).not.toThrow();
  });

  it.each(["not a url at all", "postgresql://auxel:pw@/auxel", "mysql://db.example/auxel?sslmode=require"])(
    "refuses a URL it cannot read as postgres (fails closed): %s",
    (url) => {
      inProduction(url);
      expect(() => assertDatabaseTlsPolicy()).toThrow(/DATABASE_URL/);
    },
  );

  it("an explicit local opt-out (DATABASE_TLS_POLICY=allow-plaintext) lets a non-TLS remote start, and only that value does", () => {
    inProduction("postgresql://auxel:pw@host.docker.internal:5432/auxel");
    process.env.DATABASE_TLS_POLICY = "allow-plaintext";
    expect(() => assertDatabaseTlsPolicy()).not.toThrow();
    process.env.DATABASE_TLS_POLICY = "1";
    expect(() => assertDatabaseTlsPolicy()).toThrow(/sslmode/);
  });

  it("never puts the password in the message", () => {
    inProduction(remote(""));
    expect(() => assertDatabaseTlsPolicy()).toThrow();
    try {
      assertDatabaseTlsPolicy();
    } catch (err) {
      expect(String(err)).not.toContain("s3cret-pw");
    }
  });
});
