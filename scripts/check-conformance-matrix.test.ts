/** @vitest-environment node */
/**
 * C-3 §4: the conformance check finds what the source registers and reports what the matrix lacks.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { collectApiPaths, collectClientRoutes, collectLiteralServerPaths, missingFromMatrix } from "./check-conformance-matrix";

describe("conformance matrix check (C-3)", () => {
  it("collects every client route path from App.tsx", () => {
    const routes = collectClientRoutes(readFileSync("client/src/App.tsx", "utf8"));
    expect(routes).toContain("/dashboard/visit-packet");
    expect(routes).toContain("/dashboard/therapist/accept");
    expect(routes).toContain("/");
    expect(new Set(routes).size).toBe(routes.length);
  });

  it("collects api and authApi entries and literal server routes", () => {
    const paths = collectApiPaths();
    expect(paths).toContain("/api/behavior/recommendations");
    expect(paths).toContain("/api/auth/signup");

    const literal = collectLiteralServerPaths(
      `app.post("/api/crisis/sos", h); app.get(api.prompts.path, h); app.use("/api/aac", h); app.get("/health", h);`,
    );
    expect(literal.sort()).toEqual(["/api/aac", "/api/crisis/sos", "/health"]);
  });

  it("matches on a path boundary, so a longer path does not stand in for a shorter one", () => {
    const matrix = "| `GET /api/session-logs/daily-counts` | ... |";
    expect(missingFromMatrix(["/api/session-logs", "/api/session-logs/daily-counts"], matrix)).toEqual([
      "/api/session-logs",
    ]);
  });

  it("finds a route named with a method or in a list", () => {
    const matrix = "| `GET/PUT /api/care-plan/items`, `/dashboard` | ... |";
    expect(missingFromMatrix(["/api/care-plan/items", "/dashboard", "/dashboard/config"], matrix)).toEqual([
      "/dashboard/config",
    ]);
  });
});
