/**
 * The API returns the first zod issue's message to the caregiver (issues[0].message, shown by apiFetch). zod 4
 * rewrote its default wording; the error map keeps the zod 3 wording. Every expected string below was printed by
 * zod 3.25.76 for the same schema and input.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z, type ZodType } from "zod";
import { installZod3Messages, zod3ErrorMap } from "./zodMessages";

function firstMessage(schema: ZodType, input: unknown): string {
  const result = schema.safeParse(input);
  if (result.success) throw new Error("expected the input to be rejected");
  return result.error.issues[0].message;
}

describe("zod 3 wording under zod 4", () => {
  beforeAll(() => installZod3Messages());
  afterAll(() => installZod3Messages());

  it.each([
    ["missing field", z.object({ a: z.string() }), {}, "Required"],
    ["wrong type", z.string(), 5, "Expected string, received number"],
    ["null", z.string(), null, "Expected string, received null"],
    ["array for object", z.object({}), [], "Expected object, received array"],
    ["float for int", z.number().int(), 1.5, "Expected integer, received float"],
    ["string min", z.string().min(8), "abc", "String must contain at least 8 character(s)"],
    ["string max", z.string().max(3), "abcdef", "String must contain at most 3 character(s)"],
    ["string length", z.string().length(4), "abc", "String must contain exactly 4 character(s)"],
    ["array min", z.array(z.string()).min(1), [], "Array must contain at least 1 element(s)"],
    ["array max", z.array(z.string()).max(2), ["a", "b", "c"], "Array must contain at most 2 element(s)"],
    ["number min", z.number().min(1), 0, "Number must be greater than or equal to 1"],
    ["number positive", z.number().positive(), 0, "Number must be greater than 0"],
    ["number max", z.number().max(10), 11, "Number must be less than or equal to 10"],
    ["number lt", z.number().lt(10), 10, "Number must be less than 10"],
    ["multiple of", z.number().multipleOf(5), 7, "Number must be a multiple of 5"],
    ["email", z.string().email(), "nope", "Invalid email"],
    ["url", z.string().url(), "nope", "Invalid url"],
    ["uuid", z.string().uuid(), "nope", "Invalid uuid"],
    ["datetime", z.string().datetime(), "nope", "Invalid datetime"],
    ["regex", z.string().regex(/^a$/), "b", "Invalid"],
    ["enum", z.enum(["a", "b"]), "c", "Invalid enum value. Expected 'a' | 'b', received 'c'"],
    ["literal", z.literal("x"), "y", 'Invalid literal value, expected "x"'],
    ["strict keys", z.object({ a: z.string() }).strict(), { a: "x", b: 1, c: 2 }, "Unrecognized key(s) in object: 'b', 'c'"],
    ["union", z.union([z.string(), z.number()]), true, "Invalid input"],
    ["refine", z.string().refine(() => false), "a", "Invalid input"],
  ])("%s", (_label, schema, input, expected) => {
    expect(firstMessage(schema, input)).toBe(expected);
  });

  it("keeps a message the schema sets itself", () => {
    expect(firstMessage(z.string().min(8, "Password must be at least 8 characters."), "abc")).toBe(
      "Password must be at least 8 characters.",
    );
    expect(firstMessage(z.string().refine(() => false, { message: "Pick a board." }), "a")).toBe("Pick a board.");
  });

  it("names the allowed values of a discriminated union", () => {
    const schema = z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("a") }),
      z.object({ kind: z.literal("b") }),
    ]);
    expect(firstMessage(schema, { kind: "c" })).toBe("Invalid discriminator value. Expected 'a' | 'b'");
  });

  it("defers to zod for an issue it does not map", () => {
    expect(zod3ErrorMap({ code: "invalid_key", origin: "record", issues: [], input: {} })).toBeUndefined();
  });
});
