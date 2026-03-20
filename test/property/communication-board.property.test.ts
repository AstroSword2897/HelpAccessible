/**
 * Property-based tests (fast-check): random inputs → invariants must hold.
 * Catches edge cases single loops often miss; runs in default `npm test` (fast).
 */
import * as fc from "fast-check";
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

const iconPresetArb = fc.constantFrom(...COMMUNICATION_ICON_PRESET_IDS);
const intentArb = fc.constantFrom(...COMMUNICATION_INTENTS);

/** Partial icon map: any intent may be a preset, garbage string, or absent */
const rawIconsArb = fc.dictionary(intentArb, fc.oneof(iconPresetArb, fc.string()), {
  maxKeys: 4,
});

const rawLabelsArb = fc.dictionary(intentArb, fc.string(), { maxKeys: 4 });

const rawBoardArb = fc.record({
  icons: fc.option(rawIconsArb, { nil: undefined }),
  labels: fc.option(rawLabelsArb, { nil: undefined }),
});

const domainScoreArb = fc.integer({ min: 1, max: 3 }) as fc.Arbitrary<1 | 2 | 3>;

const domainScoresArb: fc.Arbitrary<AssessmentDomainScores> = fc.record({
  communication: domainScoreArb,
  social: domainScoreArb,
  adaptive: domainScoreArb,
  play: domainScoreArb,
  physical: fc.option(domainScoreArb, { nil: undefined }),
  advanced: fc.option(domainScoreArb, { nil: undefined }),
});

describe("communication board (property-based)", () => {
  it("normalize never throws; output is a valid CommunicationBoardSettings shape", () => {
    fc.assert(
      fc.property(fc.oneof(fc.anything(), rawBoardArb), (raw) => {
        const n = normalizeCommunicationBoard(raw);
        expect(n.icons).toBeDefined();
        for (const k of COMMUNICATION_INTENTS) {
          const v = n.icons[k];
          if (v !== undefined) {
            expect(COMMUNICATION_ICON_PRESET_IDS as readonly string[]).toContain(v);
          }
        }
        if (n.labels) {
          for (const v of Object.values(n.labels)) {
            expect(typeof v).toBe("string");
            expect(v.length).toBeLessThanOrEqual(40);
          }
        }
      }),
      { numRuns: 400 },
    );
  });

  it("orderIntentsForAssessment returns a permutation of COMMUNICATION_INTENTS", () => {
    fc.assert(
      fc.property(fc.option(domainScoresArb, { nil: undefined }), (scores) => {
        const ordered = orderIntentsForAssessment(scores ?? undefined);
        expect(ordered).toHaveLength(COMMUNICATION_INTENTS.length);
        expect(new Set(ordered).size).toBe(COMMUNICATION_INTENTS.length);
        for (const k of ordered) {
          expect(COMMUNICATION_INTENTS).toContain(k);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("resolvedIconId / resolvedLabel are stable for normalized boards", () => {
    fc.assert(
      fc.property(rawBoardArb, (raw) => {
        const board = normalizeCommunicationBoard(raw);
        for (const intent of COMMUNICATION_INTENTS) {
          const id = resolvedIconId(intent, board);
          expect(COMMUNICATION_ICON_PRESET_IDS as readonly string[]).toContain(id);
          const label = resolvedLabel(intent, board);
          expect(label.length).toBeGreaterThan(0);
        }
      }),
      { numRuns: 300 },
    );
  });
});
