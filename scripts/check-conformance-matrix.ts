/**
 * C-3: every client route and every API path has a row in docs/FUNCTIONAL_CONFORMANCE.md
 * (docs/backlog/C-3-conformance-matrix-complete.md). Run: `npm run check:conformance`.
 *
 * Client routes come from `<Route path>` in client/src/App.tsx. API paths come from the `api` and `authApi`
 * contracts and from routes registered with a literal path anywhere in server/ (tests and test harnesses
 * excluded). A path counts as covered when the matrix names it on a path boundary.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { api, authApi } from "../shared/routes";

const ROUTE_PATH = /<Route\s+path="([^"]+)"/g;
const LITERAL_SERVER_ROUTE = /app\.(?:get|post|put|patch|delete|use)\(\s*"(\/(?:api|health|ready|internal)[^"]*)"/g;
/** Characters that continue a path: a match followed by one of these is part of a longer path. */
const PATH_CONTINUES = "[A-Za-z0-9_/:.-]";

function unique(items: readonly string[]): string[] {
  return [...new Set(items)];
}

export function collectClientRoutes(appTsx: string): string[] {
  return unique([...appTsx.matchAll(ROUTE_PATH)].map((m) => m[1]));
}

/** Keys under an endpoint that hold schemas, not endpoints. */
const SCHEMA_KEYS = new Set(["input", "query", "responses"]);

/** Every endpoint (an object with a string `path`; `authApi` entries carry no `method`) of the shared API contracts. */
export function collectApiPaths(): string[] {
  const paths: string[] = [];
  const walk = (value: unknown): void => {
    if (!value || typeof value !== "object") return;
    const entry = value as { path?: unknown };
    if (typeof entry.path === "string" && entry.path.startsWith("/")) {
      paths.push(entry.path);
      return;
    }
    for (const [key, child] of Object.entries(value)) {
      if (!SCHEMA_KEYS.has(key)) walk(child);
    }
  };
  walk(api);
  walk(authApi);
  return unique(paths);
}

export function collectLiteralServerPaths(source: string): string[] {
  return unique([...source.matchAll(LITERAL_SERVER_ROUTE)].map((m) => m[1]));
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Items the matrix does not name on a path boundary, in the order given. */
export function missingFromMatrix(items: readonly string[], matrix: string): string[] {
  return items.filter((item) => !new RegExp(`${escapeRegExp(item)}(?!${PATH_CONTINUES})`).test(matrix));
}

function serverSources(root: string): string {
  const files = execFileSync("git", ["ls-files", "server"], { cwd: root, encoding: "utf8" })
    .split("\n")
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !/TestHarness\.ts$/.test(f) && !f.startsWith("server/blmVerification/"));
  return files.map((f) => readFileSync(join(root, f), "utf8")).join("\n");
}

export function conformanceGaps(root: string): { routes: string[]; paths: string[] } {
  const matrix = readFileSync(join(root, "docs/FUNCTIONAL_CONFORMANCE.md"), "utf8");
  const routes = collectClientRoutes(readFileSync(join(root, "client/src/App.tsx"), "utf8"));
  const paths = unique([...collectApiPaths(), ...collectLiteralServerPaths(serverSources(root))]);
  return { routes: missingFromMatrix(routes, matrix), paths: missingFromMatrix(paths, matrix) };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
  const gaps = conformanceGaps(root);
  for (const route of gaps.routes) console.error(`check:conformance: client route without a row: ${route}`);
  for (const path of gaps.paths) console.error(`check:conformance: API path without a row: ${path}`);
  const total = gaps.routes.length + gaps.paths.length;
  console.log(total === 0 ? "check:conformance: OK" : `check:conformance: ${total} missing`);
  process.exitCode = total === 0 ? 0 : 1;
}
