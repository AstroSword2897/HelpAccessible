// docs/security/DEPENDENCY_AUDIT_2026-12-06.md (drizzle 0.45) + SEC-07: drizzle puts every query parameter (emails,
// password hashes, child notes) into its error message. Those values must never leave the database layer, because
// about 100 call sites log err.message or the error itself. Runs a failing query through a real drizzle instance.
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { DrizzleQueryError } from "drizzle-orm";
import { users } from "@shared/schema";
import { installQueryErrorPrivacy } from "./queryErrorPrivacy";
import { pgErrorCode } from "./pgErrors";

const EMAIL = "parent-private@example.org";
const HASH = "argon2-hash-value-not-for-logs";

function dbWhoseQueriesFail(code = "23505") {
  const driverError = Object.assign(new Error('duplicate key value violates unique constraint "users_email_unique"'), {
    code,
    constraint: "users_email_unique",
  });
  const client = { query: async () => Promise.reject(driverError) };
  return drizzle(client as never);
}

async function failedInsert(): Promise<unknown> {
  installQueryErrorPrivacy();
  try {
    await dbWhoseQueriesFail().insert(users).values({ email: EMAIL, passwordHash: HASH, name: "Parent", role: "caregiver" } as never);
  } catch (err) {
    return err;
  }
  throw new Error("the query was expected to fail");
}

describe("drizzle query errors carry no parameter values", () => {
  it("the message keeps the SQL (placeholders) but not the values", async () => {
    const err = (await failedInsert()) as Error;
    expect(err.message).toMatch(/^Failed query: insert into "users"/);
    expect(err.message).toMatch(/params: \[\d+ redacted\]/);
    expect(err.message).not.toContain(EMAIL);
    expect(err.message).not.toContain(HASH);
  });

  it("logging the whole error (console.error / util.inspect, stack included) shows no values", async () => {
    const err = await failedInsert();
    const printed = inspect(err, { depth: 5 });
    expect(printed).not.toContain(EMAIL);
    expect(printed).not.toContain(HASH);
  });

  it("stays a DrizzleQueryError and keeps the driver error as its cause", async () => {
    const err = await failedInsert();
    expect(err).toBeInstanceOf(DrizzleQueryError);
    expect(pgErrorCode(err)).toBe("23505");
    expect(((err as { cause?: { constraint?: string } }).cause)?.constraint).toBe("users_email_unique");
  });

  it("installing twice does not wrap twice", async () => {
    installQueryErrorPrivacy();
    const err = (await failedInsert()) as Error;
    expect(err.message.match(/redacted/g)).toHaveLength(1);
  });
});
