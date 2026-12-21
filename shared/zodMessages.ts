/**
 * zod 3 default messages under zod 4.
 *
 * Routes return the first issue's message and the client shows it to the caregiver, so the upgrade must not change
 * the wording people see. zod 4 rewrote its defaults ("Required" became "Invalid input: expected string, received
 * undefined"). This map restores the zod 3 text for the issue codes the app produces. A message a schema sets itself
 * always wins over this map; an issue the map does not cover falls back to zod's own wording.
 *
 * installZod3Messages() runs once in each entry point (server, client, services, test setup).
 */
import { z } from "zod";
import type { core } from "zod";

type RawIssue = core.$ZodRawIssue;

/** zod 3's getParsedType names, which its "received" wording used. */
function parsedType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (value instanceof Date) return "date";
  if (value instanceof Map) return "map";
  if (value instanceof Set) return "set";
  if (value instanceof Promise) return "promise";
  if (typeof value === "number" && Number.isNaN(value)) return "nan";
  return typeof value;
}

function quoted(values: readonly unknown[]): string {
  return values.map((v) => `'${String(v)}'`).join(" | ");
}

function invalidType(issue: Extract<RawIssue, { code: "invalid_type" }>): string {
  if (issue.input === undefined) return "Required";
  const received = parsedType(issue.input);
  // z.number().int() given a fraction: zod 3 named the number's kind.
  if (issue.expected === "int") return `Expected integer, received ${received === "number" ? "float" : received}`;
  return `Expected ${issue.expected}, received ${received}`;
}

type SizeIssue = Extract<RawIssue, { code: "too_small" }> | Extract<RawIssue, { code: "too_big" }>;

function sizeMessage(issue: SizeIssue): string | undefined {
  const small = issue.code === "too_small";
  const bound = small ? issue.minimum : issue.maximum;
  const { exact, inclusive } = issue;
  switch (issue.origin) {
    case "string":
      return `String must contain ${exact ? "exactly" : inclusive ? (small ? "at least" : "at most") : small ? "over" : "under"} ${bound} character(s)`;
    case "array":
    case "set":
      return `Array must contain ${exact ? "exactly" : inclusive ? (small ? "at least" : "at most") : small ? "more than" : "less than"} ${bound} element(s)`;
    case "number":
    case "int":
    case "bigint":
      return `Number must be ${exact ? "exactly equal to " : small ? (inclusive ? "greater than or equal to " : "greater than ") : inclusive ? "less than or equal to " : "less than "}${bound}`;
    case "date":
      return `Date must be ${exact ? "exactly equal to " : small ? (inclusive ? "greater than or equal to " : "greater than ") : inclusive ? "smaller than or equal to " : "smaller than "}${new Date(Number(bound))}`;
    default:
      return undefined;
  }
}

const FORMAT_NAMES: Readonly<Record<string, string>> = { guid: "uuid", datetime: "datetime", url: "url", email: "email" };

function formatMessage(issue: Extract<RawIssue, { code: "invalid_format" }>): string {
  switch (issue.format) {
    case "regex":
      return "Invalid";
    case "starts_with":
      return `Invalid input: must start with "${(issue as { prefix?: string }).prefix}"`;
    case "ends_with":
      return `Invalid input: must end with "${(issue as { suffix?: string }).suffix}"`;
    case "includes":
      return `Invalid input: must include "${(issue as { includes?: string }).includes}"`;
    default:
      return `Invalid ${FORMAT_NAMES[issue.format] ?? issue.format}`;
  }
}

function invalidValue(issue: Extract<RawIssue, { code: "invalid_value" }>): string {
  if (issue.values.length === 1) return `Invalid literal value, expected ${JSON.stringify(issue.values[0])}`;
  return `Invalid enum value. Expected ${quoted(issue.values)}, received '${String(issue.input)}'`;
}

/** The zod 3 message for an issue, or undefined to let zod use its own wording. */
export function zod3ErrorMap(issue: RawIssue): string | undefined {
  switch (issue.code) {
    case "invalid_type":
      return invalidType(issue);
    case "too_small":
    case "too_big":
      return sizeMessage(issue);
    case "invalid_format":
      return formatMessage(issue);
    case "invalid_value":
      return invalidValue(issue);
    case "not_multiple_of":
      return `Number must be a multiple of ${issue.divisor}`;
    case "unrecognized_keys":
      return `Unrecognized key(s) in object: ${issue.keys.map((k) => `'${k}'`).join(", ")}`;
    case "invalid_union": {
      const options = "options" in issue && Array.isArray(issue.options) ? issue.options : [];
      if (issue.discriminator !== undefined && options.length > 0) {
        return `Invalid discriminator value. Expected ${quoted(options)}`;
      }
      return "Invalid input";
    }
    case "custom":
      return "Invalid input";
    default:
      return undefined;
  }
}

/** Make zod 4 produce zod 3 default messages in this process. Safe to call more than once. */
export function installZod3Messages(): void {
  z.config({ customError: zod3ErrorMap });
}
