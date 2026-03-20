/**
 * Concurrent / async scheduling stress — NOT the same as single-threaded loops.
 * Exposes race assumptions if shared mutable state were ever introduced; here
 * validates that parallel async work completes without throwing.
 *
 * Env: CONCURRENCY_STRESS (default 2000), PER_TASK (default 50)
 */
import { describe, expect, it } from "vitest";
import {
  COMMUNICATION_ICON_PRESET_IDS,
  normalizeCommunicationBoard,
  orderIntentsForAssessment,
  resolvedIconId,
  resolvedLabel,
} from "../../shared/communicationBoard";
import type { AssessmentDomainScores } from "../../shared/schema";

const CONCURRENCY = Number(process.env.CONCURRENCY_STRESS ?? "2000");
const PER_TASK = Number(process.env.PER_TASK_OPS ?? "50");

describe("communication board concurrent stress", () => {
  it(
    `Promise.all: ${CONCURRENCY} parallel chains × ${PER_TASK} ops (normalize + resolve + order)`,
    { timeout: 120_000 },
    async () => {
      const junk = (i: number) =>
        ({
          icons: {
            need: COMMUNICATION_ICON_PRESET_IDS[i % COMMUNICATION_ICON_PRESET_IDS.length],
            distress: i % 2 === 0 ? "bad-icon" : "alert-circle",
          },
        }) as const;

      await Promise.all(
        Array.from({ length: CONCURRENCY }, (_, i) =>
          Promise.resolve().then(() => {
            for (let j = 0; j < PER_TASK; j++) {
              const n = normalizeCommunicationBoard(junk(i + j));
              const scores: AssessmentDomainScores = {
                communication: ((i + j) % 3) + 1,
                social: 1,
                adaptive: 2,
                play: 3,
              };
              orderIntentsForAssessment(scores);
              for (const intent of ["need", "distress", "refusal", "help"] as const) {
                resolvedIconId(intent, n);
                resolvedLabel(intent, n);
              }
            }
          }),
        ),
      );

      expect(true).toBe(true);
    },
  );

  it("staggered microtasks (async depth) + sync work", async () => {
    const batches = 100;
    const depth = 20;
    for (let b = 0; b < batches; b++) {
      let p: Promise<void> = Promise.resolve();
      for (let d = 0; d < depth; d++) {
        p = p.then(() =>
          Promise.resolve().then(() => {
            normalizeCommunicationBoard({ icons: { help: "life-buoy" } });
          }),
        );
      }
      await p;
    }
    expect(true).toBe(true);
  });
});
