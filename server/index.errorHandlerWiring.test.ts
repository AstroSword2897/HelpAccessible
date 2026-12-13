/** @vitest-environment node */
/**
 * B-1: server/index.ts boots the whole app at import, so it can't be mounted in a test. This pins its wiring: the
 * real final error handler is the tested createApiErrorHandler on the app logger, and nothing prints raw errors.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(join(__dirname, "index.ts"), "utf8");

describe("server/index.ts error handler wiring (B-1)", () => {
  it("mounts createApiErrorHandler on the structured app logger", () => {
    expect(source).toMatch(/import \{ createApiErrorHandler \} from "\.\/http\/apiErrorHandler";/);
    expect(source).toContain("app.use(createApiErrorHandler(logger));");
  });

  it("no longer prints errors raw with console.error", () => {
    expect(source).not.toContain('console.error("Internal Server Error:"');
  });
});
