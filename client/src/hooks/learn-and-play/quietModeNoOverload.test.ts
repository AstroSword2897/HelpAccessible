/**
 * AUX-128 F-1b: Quiet Mode never emits SENSORY_OVERLOAD_DETECTED (review rule 10).
 * Intended behaviour: docs/backlog/AUX-128.md §1b.
 *
 * Static: no module reachable by import from the Quiet Mode modules mentions the overload event or the
 * adaptive event route, so Quiet Mode has no way to send one. Behavioural: exercising the controller
 * makes no adaptive request at all.
 */
import fs from "node:fs";
import path from "node:path";
import { randomInt } from "node:crypto";
import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { server } from "../../../../test/setup";
import { clearQuietModePersisted } from "@/lib/learn-and-play/play-comm/quietModePersist";
import { useQuietModeController } from "./useQuietModeController";

const ROOT = path.resolve(__dirname, "../../../..");
const QUIET_MODE_MODULES = [
  "shared/learn-and-play/play-comm/quietMode.ts",
  "client/src/lib/learn-and-play/play-comm/quietModePersist.ts",
  "client/src/lib/learn-and-play/play-comm/mergeQuietModeWithAdaptive.ts",
  "client/src/hooks/learn-and-play/useQuietModeController.ts",
  "client/src/components/learn-and-play/play-comm/QuietModeToggle.tsx",
];
/** What a module would need to send an overload event or any adaptive event. */
const FORBIDDEN = [/SENSORY_OVERLOAD_DETECTED/, /\/api\/adaptive\/event/, /\badaptive\.applyEvent\b/, /\buseApplyAdaptiveEvent\b/];

const EXTENSIONS = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];

/** Resolves a project import to a file, or null for packages (react, zod, ...). */
function resolveImport(fromFile: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith("@/")) base = path.join(ROOT, "client/src", specifier.slice(2));
  else if (specifier.startsWith("@shared/")) base = path.join(ROOT, "shared", specifier.slice("@shared/".length));
  else if (specifier.startsWith(".")) base = path.resolve(path.dirname(fromFile), specifier);
  else return null;
  for (const ext of EXTENSIONS) {
    const candidate = base + ext;
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  throw new Error(`unresolved import "${specifier}" from ${path.relative(ROOT, fromFile)}`);
}

function importsOf(file: string): string[] {
  const sf = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const specifiers: string[] = [];
  sf.forEachChild((node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      specifiers.push(node.moduleSpecifier.text);
    }
  });
  return specifiers;
}

const printer = ts.createPrinter({ removeComments: true });

/** The module's code with comments removed: a comment that states the rule is not a way to break it. */
function codeWithoutComments(file: string): string {
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return printer.printFile(ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, kind));
}

/** Every project file reachable by import from the roots, roots included. */
function importClosure(roots: string[]): string[] {
  const seen = new Set<string>();
  const queue = roots.map((r) => path.join(ROOT, r));
  while (queue.length > 0) {
    const file = queue.shift()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const spec of importsOf(file)) {
      const resolved = resolveImport(file, spec);
      if (resolved && !seen.has(resolved)) queue.push(resolved);
    }
  }
  return [...seen].map((f) => path.relative(ROOT, f)).sort();
}

describe("Quiet Mode never emits SENSORY_OVERLOAD_DETECTED (rule 10)", () => {
  it("no module Quiet Mode can reach mentions the overload event or the adaptive event route", () => {
    const closure = importClosure(QUIET_MODE_MODULES);
    expect(closure).toEqual(expect.arrayContaining(QUIET_MODE_MODULES));

    const offenders = closure.flatMap((file) => {
      const source = codeWithoutComments(path.join(ROOT, file));
      return FORBIDDEN.filter((pattern) => pattern.test(source)).map((pattern) => `${file}: ${pattern}`);
    });
    expect(offenders).toEqual([]);
  });

  describe("controller in use", () => {
    const childIds = [randomInt(1, 1_000_000), randomInt(1_000_000, 2_000_000)];
    afterEach(() => childIds.forEach((id) => clearQuietModePersisted(id)));

    it("enabling, toggling, restoring, switching child and disabling make no adaptive request", async () => {
      const requests: string[] = [];
      const record = ({ request }: { request: Request }) => {
        requests.push(`${request.method} ${new URL(request.url).pathname}`);
      };
      server.events.on("request:start", record);
      try {
        const { result, rerender } = renderHook(({ childId, enabled }) => useQuietModeController(childId, enabled), {
          initialProps: { childId: childIds[0], enabled: true },
        });
        await waitFor(() => expect(result.current.active).toBe(true));
        act(() => result.current.toggle());
        act(() => result.current.restore());
        rerender({ childId: childIds[1], enabled: true });
        await waitFor(() => expect(result.current.active).toBe(true));
        rerender({ childId: childIds[1], enabled: false });
        await waitFor(() => expect(result.current.active).toBe(false));
      } finally {
        server.events.removeListener("request:start", record);
      }

      expect(requests.filter((r) => r.includes("/api/adaptive"))).toEqual([]);
      expect(requests).toEqual([]);
    });
  });
});
