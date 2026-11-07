/** @vitest-environment node */
/**
 * RAG-1 §2.1 and §5 (P5.6, 2026-10-28): source evidence joins the BLM's answer in the recommendations handler.
 * With the flag off the response carries no `evidence`; with it on, every recommended idea gets E1, E2 or E3, and the
 * BLM's own fields are unchanged. A failed retrieval attaches nothing and still answers 200. The corpus is synthetic.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { resetStorageForTests, storage } from "../storage";
import { EVIDENCE_COPY } from "@shared/rag/evidence";
import { api } from "@shared/routes";
import { MemoryEvidenceIndex, type EvidenceIndex, type MemoryChunk } from "../rag/evidenceIndex";
import type { BehaviorRouteDeps } from "./registerBehaviorRoutes";
import { seedFamily, withBehaviorApp } from "./behaviorTestHarness";

/**
 * seedFamily logs one hard moment and no tablet data. One moment is below every pattern's sample threshold (M2,
 * docs/behavior/BLM_MEASUREMENT_FIXES.md), so the BLM rightly suggests nothing. A second matching entry gives a real
 * A→B pattern and two ideas for the evidence to attach to.
 */
async function seedFamilyWithRepeat(label: string) {
  const family = await seedFamily(label);
  await storage.createBehaviorEvent({
    childId: family.childId,
    antecedent: `${label} antecedent`,
    behavior: "hitting",
    consequence: "removed",
    severity: "high",
    contextTags: [],
    notes: null,
    occurredAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
  });
  return family;
}

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => resetStorageForTests());

type Body = { recommendations: { interventionId: string }[]; computedAt?: string; evidence?: Record<string, unknown> & { byIntervention: Record<string, { rule: string; records: { evidenceId: string }[]; cautions: string[] }> } };

const SOURCE = { sourceId: "syn-ok", title: "Synthetic guide", url: "https://example.invalid/guide", permissionStatus: "granted", reviewDue: "2099-12-31" };
const passage = (evidenceId: string, interventionId: string, caution = false): MemoryChunk => ({
  evidenceId,
  sourceId: SOURCE.sourceId,
  section: "Section",
  passage: "A synthetic passage about this idea.",
  sourceUrl: null,
  publicationDate: null,
  limitations: caution ? "Synthetic limitation" : null,
  tags: [
    { kind: "intervention", value: interventionId, status: "approved" },
    ...(caution ? [{ kind: "caution" as const, value: interventionId, status: "approved" as const }] : []),
  ],
});

const searched: string[] = [];
const spy = (inner: EvidenceIndex): EvidenceIndex => ({
  search: (q) => {
    searched.push(q.interventionId);
    return inner.search(q);
  },
});
const deps = (on: boolean, index: EvidenceIndex | (() => never)): BehaviorRouteDeps => ({
  ragEnabled: () => on,
  evidenceIndex: typeof index === "function" ? index : () => spy(index),
});
const EMPTY = new MemoryEvidenceIndex([SOURCE], []);

type Family = Awaited<ReturnType<typeof seedFamily>>;

/** The same family's recommendations, asked with the flag on or off. */
async function recommendationsFor(family: Family, on: boolean, index: EvidenceIndex | (() => never)): Promise<{ status: number; body: Body }> {
  let out = { status: 0, body: {} as Body };
  await withBehaviorApp(
    family.caregiver,
    async (request) => {
      const res = await request("GET", `/api/behavior/recommendations?childId=${family.childId}`);
      out = { status: res.status, body: res.json as Body };
    },
    deps(on, index),
  );
  return out;
}

/** The BLM's part of the response: everything but `evidence` and the time it was computed. */
const blmFields = ({ evidence: _e, computedAt: _c, ...rest }: Body) => rest;

describe("source evidence on recommendations (RAG-1, P5.6)", () => {
  beforeEach(() => {
    searched.length = 0;
  });

  it("with the flag off there is no evidence and the index is never searched", async () => {
    const { status, body } = await recommendationsFor(await seedFamilyWithRepeat("rag"), false, EMPTY);
    expect(status).toBe(200);
    expect(body.recommendations.length).toBeGreaterThan(0);
    expect(body).not.toHaveProperty("evidence");
    expect(searched).toEqual([]);
  });

  it("with the flag on and nothing in the library, every idea is E3 and the BLM's fields are unchanged", async () => {
    const family = await seedFamilyWithRepeat("rag");
    const off = await recommendationsFor(family, false, EMPTY);
    const on = await recommendationsFor(family, true, EMPTY);
    expect(blmFields(on.body)).toEqual(blmFields(off.body));
    const ids = on.body.recommendations.map((r) => r.interventionId);
    expect(Object.keys(on.body.evidence!.byIntervention).sort()).toEqual([...ids].sort());
    for (const id of ids) expect(on.body.evidence!.byIntervention[id]).toEqual({ rule: "E3", records: [], cautions: [] });
    expect(searched.sort()).toEqual([...ids].sort());
  });

  it("an approved passage gives E1, and an approved caution gives E2 with the clinician wording", async () => {
    const family = await seedFamilyWithRepeat("rag");
    const { body: plain } = await recommendationsFor(family, false, EMPTY);
    const [first, second] = plain.recommendations.map((r) => r.interventionId);
    expect(second).toBeDefined();
    const corpus = new MemoryEvidenceIndex([SOURCE], [passage("syn-ok:a:1", first), passage("syn-ok:b:1", second, true)]);
    const { body } = await recommendationsFor(family, true, corpus);
    expect(body.evidence!.byIntervention[first]).toMatchObject({ rule: "E1", records: [{ evidenceId: "syn-ok:a:1" }], cautions: [] });
    expect(body.evidence!.byIntervention[second]).toMatchObject({
      rule: "E2",
      records: [{ evidenceId: "syn-ok:b:1" }],
      cautions: [EVIDENCE_COPY.caution, "Synthetic limitation"],
    });
    expect(blmFields(body)).toEqual(blmFields(plain));
    // The client reads the response through this schema; it must keep `evidence`, not strip it.
    expect(api.behaviorRecommendations.get.responses[200].parse(body).evidence).toEqual(body.evidence);
  });

  it("an index that can't be opened (no database) attaches nothing and still answers 200", async () => {
    const family = await seedFamilyWithRepeat("rag");
    const { body: plain } = await recommendationsFor(family, false, EMPTY);
    const { status, body } = await recommendationsFor(family, true, () => {
      throw new Error("Database is not configured.");
    });
    expect(status).toBe(200);
    expect(body).not.toHaveProperty("evidence");
    expect(blmFields(body)).toEqual(blmFields(plain));
  });

  it("a failing index attaches nothing and still answers 200 with the same ideas", async () => {
    const family = await seedFamilyWithRepeat("rag");
    const { body: plain } = await recommendationsFor(family, false, EMPTY);
    const broken: EvidenceIndex = { search: () => Promise.reject(new Error("index down")) };
    const { status, body } = await recommendationsFor(family, true, broken);
    expect(status).toBe(200);
    expect(body).not.toHaveProperty("evidence");
    expect(blmFields(body)).toEqual(blmFields(plain));
  });
});
