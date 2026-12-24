/**
 * F-5 (docs/backlog/F-5-server-logs-through-pino.md): server runtime logs go through the structured logger, so they
 * are collectable and redacted. A console call is allowed only where the table below says why.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { withoutEmailAddresses } from "./log";

const SERVER_DIR = path.resolve(__dirname);
const CONSOLE_CALL = /\bconsole\.(log|info|warn|error|debug)\(/g;
const UNLIMITED = Number.POSITIVE_INFINITY;

/** File (relative to server/) → how many console calls it may keep, and why. */
const ALLOWED: Record<string, { max: number; why: string }> = {
  "rag/ingest.ts": { max: UNLIMITED, why: "operator command-line tool; output is for the terminal" },
  "instrumentation.ts": { max: UNLIMITED, why: "loads before OpenTelemetry; importing pino here breaks log correlation" },
  "adaptiveEngine.ts": { max: 1, why: "behind the BLM wall; convert under the next approved exception" },
  "index.ts": { max: 1, why: "final error handler, replaced by the pino handler in PR #325 (B-1)" },
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === "__tests__" || name === "node_modules" ? [] : sourceFiles(full);
    return name.endsWith(".ts") && !name.endsWith(".test.ts") && !name.endsWith(".d.ts") ? [full] : [];
  });
}

describe("server logs go through the structured logger (F-5)", () => {
  it("has no console call outside the allowed files and counts", () => {
    // Arrange
    const offenders: string[] = [];

    // Act
    for (const file of sourceFiles(SERVER_DIR)) {
      const rel = path.relative(SERVER_DIR, file).split(path.sep).join("/");
      const count = (readFileSync(file, "utf8").match(CONSOLE_CALL) ?? []).length;
      const allowed = ALLOWED[rel]?.max ?? 0;
      if (count > allowed) offenders.push(`${rel}: ${count} console call(s), ${allowed} allowed`);
    }

    // Assert
    expect(offenders).toEqual([]);
  });
});

describe("withoutEmailAddresses", () => {
  it("masks a plain address", () => {
    expect(withoutEmailAddresses("550 user parent@example.com unknown")).toBe("550 user [email] unknown");
  });

  it("masks an angle-bracketed address, keeping the brackets", () => {
    expect(withoutEmailAddresses("550 5.1.1 <a.b+c@mail.example.org>: Recipient address rejected")).toBe(
      "550 5.1.1 <[email]>: Recipient address rejected",
    );
  });

  it("masks every address in the text", () => {
    expect(withoutEmailAddresses('{"to":"x@y.io","cc":"z@w.co"}')).toBe('{"to":"[email]","cc":"[email]"}');
  });

  it("leaves text without an address unchanged", () => {
    expect(withoutEmailAddresses("connect ECONNREFUSED 127.0.0.1:587")).toBe("connect ECONNREFUSED 127.0.0.1:587");
  });
});
