/**
 * High-volume invariant checks (default 50,000 iterations per block).
 * Configure with env: STRESS_ITERATIONS=50000
 */
import { describe, expect, it } from "vitest";
import {
  COMMUNICATION_ICON_PRESET_IDS,
  COMMUNICATION_INTENTS,
  normalizeCommunicationBoard,
  orderIntentsForAssessment,
  resolvedIconId,
  resolvedLabel,
} from "../../shared/communicationBoard";
import type { AssessmentDomainScores } from "../../shared/schema";

const ITER = Number(process.env.STRESS_ITERATIONS ?? "50000");
const TIMEOUT_MS = Math.min(600_000, 30_000 + ITER * 2);

function mulberry32(seed: number) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("communication board stress (50k+ iterations)", () => {
  it(
    `normalizeCommunicationBoard: ${ITER} random payloads stay valid`,
    { timeout: TIMEOUT_MS },
    () => {
      const rand = mulberry32(42);
      for (let i = 0; i < ITER; i++) {
        const raw = {
          icons: {
            need: COMMUNICATION_ICON_PRESET_IDS[Math.floor(rand() * COMMUNICATION_ICON_PRESET_IDS.length)],
            distress:
              rand() > 0.3
                ? COMMUNICATION_ICON_PRESET_IDS[Math.floor(rand() * COMMUNICATION_ICON_PRESET_IDS.length)]
                : "invalid-" + i,
            refusal: rand() > 0.5 ? "hand" : undefined,
            help: rand() > 0.8 ? "life-buoy" : "not-valid",
          },
          labels:
            rand() > 0.7
              ? {
                  need: "x".repeat(Math.floor(rand() * 60)),
                  distress: rand() > 0.5 ? "  ok  " : "",
                }
              : undefined,
        };
        const n = normalizeCommunicationBoard(raw);
        expect(n.icons).toBeDefined();
        for (const k of COMMUNICATION_INTENTS) {
          const v = n.icons[k];
          if (v !== undefined) {
            expect(COMMUNICATION_ICON_PRESET_IDS).toContain(v);
          }
        }
        if (n.labels) {
          for (const v of Object.values(n.labels)) {
            expect(v.length).toBeLessThanOrEqual(40);
          }
        }
      }
    },
  );

  it(
    `resolvedIconId + resolvedLabel: ${ITER} rounds with deterministic boards`,
    { timeout: TIMEOUT_MS },
    () => {
      for (let i = 0; i < ITER; i++) {
        const raw: Record<string, unknown> = {
          icons: i % 3 === 0 ? { need: "moon", help: "heart" } : {},
        };
        if (i % 7 === 0) raw.labels = { need: "Snack" };
        const board = normalizeCommunicationBoard(raw);
        for (const intent of COMMUNICATION_INTENTS) {
          const id = resolvedIconId(intent, board);
          expect(COMMUNICATION_ICON_PRESET_IDS).toContain(id);
          const label = resolvedLabel(intent, board);
          expect(label.length).toBeGreaterThan(0);
          expect(label.length).toBeLessThanOrEqual(80);
        }
      }
    },
  );

  it(
    `orderIntentsForAssessment: ${ITER} random domain score grids`,
    { timeout: TIMEOUT_MS },
    () => {
      const rand = mulberry32(99);
      for (let i = 0; i < ITER; i++) {
        const scores: AssessmentDomainScores = {
          communication: (Math.floor(rand() * 3) + 1) as 1 | 2 | 3,
          social: (Math.floor(rand() * 3) + 1) as 1 | 2 | 3,
          adaptive: (Math.floor(rand() * 3) + 1) as 1 | 2 | 3,
          play: (Math.floor(rand() * 3) + 1) as 1 | 2 | 3,
          physical: rand() > 0.5 ? ((Math.floor(rand() * 3) + 1) as 1 | 2 | 3) : undefined,
          advanced: rand() > 0.5 ? ((Math.floor(rand() * 3) + 1) as 1 | 2 | 3) : undefined,
        };
        const ordered = orderIntentsForAssessment(scores);
        expect(ordered).toHaveLength(4);
        expect(new Set(ordered).size).toBe(4);
        for (const k of ordered) {
          expect(COMMUNICATION_INTENTS).toContain(k);
        }
      }
    },
  );
});
