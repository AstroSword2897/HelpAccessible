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
    "postgresql://auxel:pw@/auxel",
  ])("accepts a database on the same machine without TLS: %s", (url) => {
    inProduction(url);
    expect(() => assertDatabaseTlsPolicy()).not.toThrow();
  });

  it("refuses an unparseable URL", () => {
    inProduction("not a url at all");
    expect(() => assertDatabaseTlsPolicy()).toThrow(/DATABASE_URL/);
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
