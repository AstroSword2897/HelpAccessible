/** @vitest-environment node */
/**
 * AVAS-1 (docs/backlog/AVAS-1-validation-registry.md): one registry for every V1 feature. Each rule has a negative
 * case that names the item it refuses, so a feature, flag, criterion or gate cannot drop out of validation silently.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  loadRepo,
  parseSpec,
  renderStatus,
  validateRegistry,
  type Registry,
  type RegistryEntry,
  type RegistryInputs,
} from "./v1-registry";

const SPEC = `# Spec
## 1. Objective
Text.
## 3. Caregiver interface
### Included components
* ABC logs
* Care plans
## 4. Child tablet
### Included components
* Talk AAC board
### Excluded components
* Playtime functions
## 8. Safety gate
Text.
## 10. Exclusions
| Component | V1 decision | Rationale |
| --- | --- | --- |
| Playtime | Excluded | Complexity |
## 18. Amendments
| # | Decision | Amends |
|---|---|---|
| A-1 | **Crisis stays** | §10 |
| A-2 | **Learn hidden** | §4 |
`;

function entry(overrides: Partial<RegistryEntry> & Pick<RegistryEntry, "id">): RegistryEntry {
  return {
    class: "core_capability",
    title: overrides.id,
    decision: "always_on",
    specRefs: [],
    amendments: [],
    flags: [],
    implementation: ["src/impl.ts"],
    notBuiltReason: null,
    tests: ["src/impl.test.ts"],
    testGap: null,
    ledgerCriteria: [],
    testGates: [],
    clinicalReview: { required: false, reason: "No clinical content" },
    owner: "engineering",
    ...overrides,
  };
}

function registry(entries?: RegistryEntry[], overrides: Partial<Registry> = {}): Registry {
  return {
    version: 1,
    spec: "docs/spec",
    entries: entries ?? [
      entry({ id: "abc-logs", specRefs: ["§3/ABC logs"], ledgerCriteria: ["V1.records"], testGates: ["SEC-3"] }),
      entry({ id: "care-plans", specRefs: ["§3/Care plans"], ledgerCriteria: ["V1.records"] }),
      entry({
        id: "playtime",
        class: "feature",
        decision: "excluded",
        specRefs: ["§4/Playtime functions", "§10/Playtime"],
        amendments: ["A-2"],
        flags: ["learnAndPlay"],
        implementation: [],
        tests: ["src/off.test.ts"],
        clinicalReview: { required: true, reviewerRole: "slp_aac" },
      }),
      entry({ id: "safety-gate", specRefs: ["§8"], amendments: ["A-1"], ledgerCriteria: ["V1.gate-rejects"] }),
      entry({ id: "talk", specRefs: ["§4/Talk AAC board"] }),
    ],
    sectionsWithoutEntry: { "§1": "Objective, no feature", "§18": "Amendments, checked per id" },
    amendmentsWithoutEntry: {},
    criteriaWithoutEntry: {},
    gatesWithoutEntry: { "REL-4": "Backup restore is infrastructure, registered later" },
    ...overrides,
  };
}

function inputs(overrides: Partial<RegistryInputs> = {}): RegistryInputs {
  const files = new Set(["src/impl.ts", "src/impl.test.ts", "src/off.test.ts"]);
  return {
    specText: SPEC,
    flags: [{ id: "learnAndPlay", v1_0: false }],
    manifest: { learnAndPlay: false },
    criteria: ["V1.records", "V1.gate-rejects"],
    gates: ["SEC-3", "REL-4"],
    exists: (p) => files.has(p),
    ...overrides,
  };
}

const replaceEntry = (id: string, change: Partial<RegistryEntry>) =>
  registry().entries.map((e) => (e.id === id ? { ...e, ...change } : e));

describe("parseSpec", () => {
  it("reads the scope bullets, the §10 rows, the sections and the amendments", () => {
    // Act
    const spec = parseSpec(SPEC);

    // Assert
    expect(spec.items).toEqual(["§3/ABC logs", "§3/Care plans", "§4/Talk AAC board", "§4/Playtime functions", "§10/Playtime"]);
    expect(spec.sections).toEqual(["§1", "§3", "§4", "§8", "§10", "§18"]);
    expect(spec.amendments).toEqual(["A-1", "A-2"]);
  });
});

describe("validateRegistry: a valid registry", () => {
  it("passes with no problems", () => {
    expect(validateRegistry(registry(), inputs())).toEqual([]);
  });
});

describe("validateRegistry: spec coverage", () => {
  it("refuses a scope bullet no entry owns", () => {
    const problems = validateRegistry(registry(registry().entries.filter((e) => e.id !== "talk")), inputs());
    expect(problems).toContain("spec: §4/Talk AAC board is owned by no entry");
  });

  it("refuses a scope bullet two entries own", () => {
    const problems = validateRegistry(registry(replaceEntry("care-plans", { specRefs: ["§3/Care plans", "§3/ABC logs"] })), inputs());
    expect(problems).toContain("spec: §3/ABC logs is owned by 2 entries (abc-logs, care-plans)");
  });

  it("refuses a reference to an item the spec doesn't have", () => {
    const problems = validateRegistry(registry(replaceEntry("talk", { specRefs: ["§4/Talk AAC board", "§4/Telepathy"] })), inputs());
    expect(problems).toContain("talk: specRef §4/Telepathy is not in docs/spec");
  });

  it("refuses a spec section that is neither referenced nor set aside", () => {
    const spec = `${SPEC}## 19. New section\nText.\n`;
    expect(validateRegistry(registry(), inputs({ specText: spec }))).toContain(
      "spec: section §19 is referenced by no entry and not listed in sectionsWithoutEntry",
    );
  });

  it("refuses a section both referenced and set aside", () => {
    const problems = validateRegistry(registry(undefined, { sectionsWithoutEntry: { "§1": "x", "§18": "y", "§8": "z" } }), inputs());
    expect(problems).toContain("spec: section §8 is both referenced and listed in sectionsWithoutEntry");
  });

  it("refuses setting aside a section the spec doesn't have", () => {
    const problems = validateRegistry(registry(undefined, { sectionsWithoutEntry: { "§1": "x", "§18": "y", "§99": "z" } }), inputs());
    expect(problems).toContain("sectionsWithoutEntry: §99 is not a section of docs/spec");
  });
});

describe("validateRegistry: amendments", () => {
  it("refuses an amendment no entry claims", () => {
    const spec = SPEC.replace("| A-2 |", "| A-3 | **New** | §4 |\n| A-2 |");
    expect(validateRegistry(registry(), inputs({ specText: spec }))).toContain(
      "spec: amendment A-3 is claimed by no entry and not listed in amendmentsWithoutEntry",
    );
  });

  it("refuses an amendment both claimed and set aside", () => {
    const problems = validateRegistry(registry(undefined, { amendmentsWithoutEntry: { "A-1": "process only" } }), inputs());
    expect(problems).toContain("spec: amendment A-1 is both claimed and listed in amendmentsWithoutEntry");
  });

  it("refuses an unknown amendment id", () => {
    const problems = validateRegistry(registry(replaceEntry("talk", { amendments: ["A-9"] })), inputs());
    expect(problems).toContain("talk: amendment A-9 is not in docs/spec");
  });
});

describe("validateRegistry: release flags", () => {
  it("refuses a release flag no entry owns", () => {
    const flags = [
      { id: "learnAndPlay", v1_0: false },
      { id: "ragEvidence", v1_0: false },
    ];
    const problems = validateRegistry(registry(), inputs({ flags, manifest: { learnAndPlay: false, ragEvidence: false } }));
    expect(problems).toContain("flags: ragEvidence is owned by no entry");
  });

  it("refuses a release flag two entries own", () => {
    const problems = validateRegistry(
      registry(replaceEntry("talk", { decision: "release_flag", class: "feature", flags: ["learnAndPlay"] })),
      inputs(),
    );
    expect(problems).toContain("flags: learnAndPlay is owned by 2 entries (playtime, talk)");
  });

  it("refuses an unknown flag", () => {
    const problems = validateRegistry(registry(replaceEntry("talk", { decision: "release_flag", class: "feature", flags: ["nope"] })), inputs());
    expect(problems).toContain("talk: flag nope is not in shared/featureRegistry.ts");
  });

  it("refuses an always-on entry with a flag", () => {
    const entries = replaceEntry("playtime", { decision: "always_on" });
    expect(validateRegistry(registry(entries), inputs())).toContain("playtime: an always_on entry cannot have flags");
  });

  it("refuses a release-flag entry with no flag", () => {
    const entries = replaceEntry("talk", { decision: "release_flag", class: "feature" });
    expect(validateRegistry(registry(entries), inputs())).toContain("talk: a release_flag entry needs at least one flag");
  });

  it("refuses an excluded entry whose flag is on in V1.0", () => {
    const problems = validateRegistry(
      registry(),
      inputs({ flags: [{ id: "learnAndPlay", v1_0: true }], manifest: { learnAndPlay: true } }),
    );
    expect(problems).toContain("playtime: excluded, but flag learnAndPlay is on in V1.0");
  });

  it("refuses a V1.0 manifest that disagrees with the feature registry", () => {
    const problems = validateRegistry(registry(), inputs({ manifest: { learnAndPlay: true } }));
    expect(problems).toContain("manifest: learnAndPlay is true in release/v1.0.features.json but v1_0 is false");
  });

  it("refuses a V1.0 manifest that lacks a flag or names an unknown one", () => {
    const problems = validateRegistry(registry(), inputs({ manifest: { other: false } }));
    expect(problems).toContain("manifest: learnAndPlay is missing from release/v1.0.features.json");
    expect(problems).toContain("manifest: other is not in shared/featureRegistry.ts");
  });
});

describe("validateRegistry: ledger criteria and test gates", () => {
  it("refuses a ledger criterion no entry claims", () => {
    const problems = validateRegistry(registry(), inputs({ criteria: ["V1.records", "V1.gate-rejects", "V1.privacy"] }));
    expect(problems).toContain("ledger: V1.privacy is claimed by no entry and not listed in criteriaWithoutEntry");
  });

  it("refuses an unknown criterion", () => {
    const problems = validateRegistry(registry(replaceEntry("talk", { ledgerCriteria: ["V1.nope"] })), inputs());
    expect(problems).toContain("talk: ledger criterion V1.nope is not in release/v1-evidence-ledger.json");
  });

  it("refuses a test gate no entry claims", () => {
    const problems = validateRegistry(registry(), inputs({ gates: ["SEC-3", "REL-4", "PERF-1"] }));
    expect(problems).toContain("gates: PERF-1 is claimed by no entry and not listed in gatesWithoutEntry");
  });

  it("refuses a gate both claimed and set aside", () => {
    const problems = validateRegistry(registry(undefined, { gatesWithoutEntry: { "REL-4": "x", "SEC-3": "y" } }), inputs());
    expect(problems).toContain("gates: SEC-3 is both claimed and listed in gatesWithoutEntry");
  });

  it("refuses an unknown gate", () => {
    const problems = validateRegistry(registry(replaceEntry("talk", { testGates: ["NOPE-1"] })), inputs());
    expect(problems).toContain("talk: test gate NOPE-1 is not in release/test-gates.json");
  });
});

describe("validateRegistry: links to implementation and tests", () => {
  it("refuses a test file that doesn't exist", () => {
    const problems = validateRegistry(registry(replaceEntry("talk", { tests: ["src/gone.test.ts"] })), inputs());
    expect(problems).toContain("talk: test src/gone.test.ts does not exist");
  });

  it("refuses a test path that isn't a test file", () => {
    const problems = validateRegistry(registry(replaceEntry("talk", { tests: ["src/impl.ts"] })), inputs());
    expect(problems).toContain("talk: src/impl.ts is not a test file");
  });

  it("refuses an implementation path that doesn't exist", () => {
    const problems = validateRegistry(registry(replaceEntry("talk", { implementation: ["src/gone.ts"] })), inputs());
    expect(problems).toContain("talk: implementation src/gone.ts does not exist");
  });

  it("refuses an included entry with no implementation", () => {
    const problems = validateRegistry(registry(replaceEntry("talk", { implementation: [] })), inputs());
    expect(problems).toContain("talk: an entry that is not excluded needs an implementation path");
  });

  it("allows an unbuilt entry that says why, and reports it as not built", () => {
    const entries = replaceEntry("talk", { implementation: [], notBuiltReason: "No native project yet", tests: [], testGap: "Not built" });
    expect(validateRegistry(registry(entries), inputs())).toEqual([]);
    expect(renderStatus(registry(entries), { flags: [], ledger: {} })).toContain("- talk: not built: No native project yet");
  });

  it("refuses an entry with an implementation and a not-built reason", () => {
    const problems = validateRegistry(registry(replaceEntry("talk", { notBuiltReason: "maybe" })), inputs());
    expect(problems).toContain("talk: has an implementation and a notBuiltReason; keep one");
  });

  it("refuses an entry with neither tests nor a stated gap", () => {
    const problems = validateRegistry(registry(replaceEntry("talk", { tests: [] })), inputs());
    expect(problems).toContain("talk: no tests and no testGap; state the gap or name the tests");
  });

  it("refuses an entry with both tests and a gap", () => {
    const problems = validateRegistry(registry(replaceEntry("talk", { testGap: "none yet" })), inputs());
    expect(problems).toContain("talk: has tests and a testGap; keep one");
  });
});

describe("validateRegistry: review, ownership and structure", () => {
  it("refuses a required clinical review without a known reviewer role", () => {
    const problems = validateRegistry(registry(replaceEntry("talk", { clinicalReview: { required: true, reviewerRole: "friend" as never } })), inputs());
    expect(problems).toContain("talk: clinicalReview.reviewerRole friend is not one of behavior_clinical, slp_aac, multidisciplinary");
  });

  it("refuses a waived clinical review with no reason", () => {
    const problems = validateRegistry(registry(replaceEntry("talk", { clinicalReview: { required: false, reason: " " } })), inputs());
    expect(problems).toContain("talk: clinicalReview.reason is required when no review is required");
  });

  it("refuses an unknown owner role", () => {
    const problems = validateRegistry(registry(replaceEntry("talk", { owner: "someone" as never })), inputs());
    expect(problems).toContain("talk: owner someone is not one of engineering, product-owner");
  });

  it("refuses a duplicate id and entries out of order", () => {
    const entries = registry().entries;
    const problems = validateRegistry(registry([entries[1], entries[0], entries[0], ...entries.slice(2)]), inputs());
    expect(problems).toContain("registry: duplicate id abc-logs");
    expect(problems).toContain("registry: entries must be sorted by id (abc-logs after care-plans)");
  });

  it("refuses an unknown class or decision", () => {
    const problems = validateRegistry(registry(replaceEntry("talk", { class: "toy" as never, decision: "maybe" as never })), inputs());
    expect(problems).toContain("talk: class toy is not one of feature, core_capability, infrastructure, release_control");
    expect(problems).toContain("talk: decision maybe is not one of always_on, release_flag, excluded");
  });

  it("refuses an unknown registry version", () => {
    expect(validateRegistry({ ...registry(), version: 2 as never }, inputs())).toContain("registry: version must be 1");
  });
});

describe("renderStatus", () => {
  const ledger = {
    "V1.records": { requiredLevel: "L2", bestLevel: "L1" },
    "V1.gate-rejects": { requiredLevel: "L2", bestLevel: "none" },
  } as const;

  it("lists each entry with its derived state and the unvalidated items", () => {
    // Act
    const text = renderStatus(registry(), { flags: [{ id: "learnAndPlay", v1_0: false }], ledger });

    // Assert
    expect(text).toContain("| playtime | feature | excluded | learnAndPlay: off in V1.0 |");
    expect(text).toContain("V1.records L1 of L2");
    expect(text).toContain("- safety-gate: ledger criteria with no passing evidence (V1.gate-rejects)");
    expect(text).toContain("- talk: no ledger criterion");
    expect(text).toContain("- playtime: clinical review required (slp_aac)");
  });

  it("is deterministic: the same output on repeat and on shuffled input", () => {
    const flags = [{ id: "learnAndPlay", v1_0: false }];
    const once = renderStatus(registry(), { flags, ledger });
    const shuffled = renderStatus(registry([...registry().entries].reverse()), { flags, ledger });
    expect(renderStatus(registry(), { flags, ledger })).toBe(once);
    expect(shuffled).toBe(once);
  });
});

describe("the repository's own registry", () => {
  const root = join(__dirname, "..");

  it("passes against the real spec, flags, manifest, ledger, gates and files", async () => {
    const { registry: real, inputs: realInputs } = await loadRepo(root);
    expect(validateRegistry(real, realInputs)).toEqual([]);
  });

  it("has a current status view", async () => {
    const { registry: real, status } = await loadRepo(root);
    expect(readFileSync(join(root, "docs/release/V1_VALIDATION_STATUS.md"), "utf8")).toBe(renderStatus(real, status));
  });
});
