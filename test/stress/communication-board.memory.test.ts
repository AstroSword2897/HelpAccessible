/**
 * Memory stability: many allocations then GC — heap growth should stay bounded.
 * Requires `--expose-gc` or test is skipped (see docs/TESTING.md).
 *
 * Run: NODE_OPTIONS='--expose-gc' npx vitest run --config vitest.stress.config.ts test/stress/communication-board.memory.test.ts
 */
import { describe, expect, it } from "vitest";
import { normalizeCommunicationBoard } from "../../shared/communicationBoard";

const OPS = Number(process.env.MEMORY_STRESS_OPS ?? "400000");
const MAX_HEAP_GROWTH_BYTES = Number(process.env.MEMORY_MAX_HEAP_GROWTH ?? String(80 * 1024 * 1024));

describe("communication board memory (optional GC)", () => {
  it.skipIf(typeof globalThis.gc !== "function")(
    `heap growth after ${OPS} normalize calls stays under ${MAX_HEAP_GROWTH_BYTES} bytes`,
    { timeout: 120_000 },
    () => {
      globalThis.gc!();
      const before = process.memoryUsage().heapUsed;

      for (let i = 0; i < OPS; i++) {
        normalizeCommunicationBoard({
          icons: {
            need: i % 2 === 0 ? "heart" : "moon",
            distress: "alert-circle",
          },
          labels: i % 100 === 0 ? { need: "Hi" } : undefined,
        });
      }

      globalThis.gc!();
      const after = process.memoryUsage().heapUsed;
      const growth = after - before;
      expect(growth).toBeLessThan(MAX_HEAP_GROWTH_BYTES);
    },
  );

  it("documents skip when GC unavailable", () => {
    if (typeof globalThis.gc !== "function") {
      expect(true).toBe(true);
    }
  });
});
