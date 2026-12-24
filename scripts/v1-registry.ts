/**
 * AVAS-1: one validation registry for every V1 feature (docs/backlog/AVAS-1-validation-registry.md).
 *   npm run check:v1-registry     validate release/v1-validation-registry.json against the spec, the release flags,
 *                                 the V1.0 manifest, the evidence ledger, the test gates and the files on disk
 *   npm run render:v1-registry    write docs/release/V1_VALIDATION_STATUS.md (status is derived, never stored)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { LEVELS, type Ledger, type Level } from "./release-control";

const CLASSES = ["feature", "core_capability", "infrastructure", "release_control"] as const;
const DECISIONS = ["always_on", "release_flag", "excluded"] as const;
const REVIEWER_ROLES = ["behavior_clinical", "slp_aac", "multidisciplinary"] as const;
const OWNERS = ["engineering", "product-owner"] as const;
/** Spec headings whose bullets are scope items: each must be owned by exactly one entry. */
const SCOPE_HEADINGS = ["Included components", "Included capabilities", "Required V1 capabilities", "Excluded components"];
/** The spec section whose table rows are scope items (the explicit exclusions). */
const EXCLUSIONS_SECTION = "§10";
const TEST_FILE = /\.test\.(ts|tsx|sh)$/;

export type ClinicalReview =
  | { required: true; reviewerRole: (typeof REVIEWER_ROLES)[number] }
  | { required: false; reason: string };

export type RegistryEntry = {
  id: string;
  class: (typeof CLASSES)[number];
  title: string;
  decision: (typeof DECISIONS)[number];
  specRefs: string[];
  amendments: string[];
  flags: string[];
  implementation: string[];
  /** When an entry in V1 has no implementation yet: why. Reported as not built. */
  notBuiltReason: string | null;
  tests: string[];
  testGap: string | null;
  ledgerCriteria: string[];
  testGates: string[];
  clinicalReview: ClinicalReview;
  owner: (typeof OWNERS)[number];
};

export type Registry = {
  version: 1;
  spec: string;
  entries: RegistryEntry[];
  sectionsWithoutEntry: Record<string, string>;
  amendmentsWithoutEntry: Record<string, string>;
  criteriaWithoutEntry: Record<string, string>;
  gatesWithoutEntry: Record<string, string>;
};

export type FlagDecision = { id: string; v1_0: boolean };

export type RegistryInputs = {
  specText: string;
  flags: readonly FlagDecision[];
  manifest: Record<string, unknown>;
  criteria: readonly string[];
  gates: readonly string[];
  exists: (path: string) => boolean;
};

export type LedgerSummary = Record<string, { requiredLevel: Level; bestLevel: Level | "none" }>;
export type StatusInputs = { flags: readonly FlagDecision[]; ledger: LedgerSummary };

export type ParsedSpec = { sections: string[]; items: string[]; amendments: string[] };

const oneOf = <T extends string>(values: readonly T[], value: unknown): value is T => values.includes(value as T);

/** Sections (`## N.`), scope items (`§N/bullet` under a scope heading, `§10/row`) and §18 amendment ids. */
export function parseSpec(text: string): ParsedSpec {
  const sections: string[] = [];
  const items: string[] = [];
  const amendments: string[] = [];
  let section = "";
  let inScopeList = false;
  for (const line of text.split("\n")) {
    const sectionMatch = /^## (\d+)\. /.exec(line);
    if (sectionMatch) {
      section = `§${sectionMatch[1]}`;
      sections.push(section);
      inScopeList = false;
      continue;
    }
    if (/^#/.test(line)) {
      inScopeList = SCOPE_HEADINGS.includes(line.replace(/^#+\s*/, "").trim());
      continue;
    }
    const bullet = /^[*-] (.+)$/.exec(line);
    if (inScopeList && bullet) items.push(`${section}/${bullet[1].trim()}`);
    const row = /^\|\s*([^|]+?)\s*\|/.exec(line);
    const amendment = /^\|\s*(A-\d+)\s*\|/.exec(line);
    if (amendment) amendments.push(amendment[1]);
    else if (section === EXCLUSIONS_SECTION && row && !/^-+$/.test(row[1].replace(/[:\s]/g, "")) && row[1] !== "Component") {
      items.push(`${section}/${row[1]}`);
    }
  }
  return { sections, items, amendments };
}

function owners<T>(entries: readonly RegistryEntry[], pick: (e: RegistryEntry) => readonly T[]): Map<T, string[]> {
  const map = new Map<T, string[]>();
  for (const e of entries) for (const value of pick(e)) map.set(value, [...(map.get(value) ?? []), e.id]);
  return map;
}

/** Every id is claimed by an entry or set aside with a reason, never both (`name` says what the id is). */
function accountedFor(name: (id: string) => string, label: string, ids: readonly string[], claimed: Map<string, string[]>, setAside: Record<string, string>): string[] {
  return ids.flatMap((id) => {
    const isClaimed = (claimed.get(id) ?? []).length > 0;
    const isSetAside = Object.hasOwn(setAside, id);
    if (isClaimed && isSetAside) return [`${name(id)} is both claimed and listed in ${label}`];
    if (!isClaimed && !isSetAside) return [`${name(id)} is claimed by no entry and not listed in ${label}`];
    return [];
  });
}

function structureProblems(reg: Registry): string[] {
  const ids = reg.entries.map((e) => e.id);
  return [
    ...(reg.version === 1 ? [] : ["registry: version must be 1"]),
    ...ids.filter((id, i) => ids.indexOf(id) !== i).map((id) => `registry: duplicate id ${id}`),
    ...ids.slice(1).flatMap((id, i) => (id < ids[i] ? [`registry: entries must be sorted by id (${id} after ${ids[i]})`] : [])),
    ...reg.entries.flatMap((e) => [
      ...(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(e.id) ? [] : [`${e.id}: id must be kebab-case`]),
      ...(e.title?.trim() ? [] : [`${e.id}: title is required`]),
      ...(oneOf(CLASSES, e.class) ? [] : [`${e.id}: class ${e.class} is not one of ${CLASSES.join(", ")}`]),
      ...(oneOf(DECISIONS, e.decision) ? [] : [`${e.id}: decision ${e.decision} is not one of ${DECISIONS.join(", ")}`]),
      ...(oneOf(OWNERS, e.owner) ? [] : [`${e.id}: owner ${e.owner} is not one of ${OWNERS.join(", ")}`]),
    ]),
  ];
}

function specProblems(reg: Registry, spec: ParsedSpec): string[] {
  const refs = owners(reg.entries, (e) => e.specRefs);
  const referencedSections = new Set([...refs.keys()].map((r) => r.split("/")[0]));
  const known = new Set([...spec.items, ...spec.sections]);
  const knownAmendments = new Set(spec.amendments);
  return [
    ...spec.items.flatMap((item) => {
      const by = refs.get(item) ?? [];
      if (by.length === 0) return [`spec: ${item} is owned by no entry`];
      return by.length > 1 ? [`spec: ${item} is owned by ${by.length} entries (${[...by].sort().join(", ")})`] : [];
    }),
    ...reg.entries.flatMap((e) => e.specRefs.filter((r) => !known.has(r)).map((r) => `${e.id}: specRef ${r} is not in ${reg.spec}`)),
    ...spec.sections.flatMap((s) => {
      const isSetAside = Object.hasOwn(reg.sectionsWithoutEntry, s);
      if (referencedSections.has(s) && isSetAside) return [`spec: section ${s} is both referenced and listed in sectionsWithoutEntry`];
      if (!referencedSections.has(s) && !isSetAside) return [`spec: section ${s} is referenced by no entry and not listed in sectionsWithoutEntry`];
      return [];
    }),
    ...Object.keys(reg.sectionsWithoutEntry).filter((s) => !spec.sections.includes(s)).map((s) => `sectionsWithoutEntry: ${s} is not a section of ${reg.spec}`),
    ...reg.entries.flatMap((e) => e.amendments.filter((a) => !knownAmendments.has(a)).map((a) => `${e.id}: amendment ${a} is not in ${reg.spec}`)),
    ...accountedFor((id) => `spec: amendment ${id}`, "amendmentsWithoutEntry", spec.amendments, owners(reg.entries, (e) => e.amendments), reg.amendmentsWithoutEntry),
  ];
}

function flagProblems(reg: Registry, flags: readonly FlagDecision[], manifest: Record<string, unknown>): string[] {
  const byId = new Map(flags.map((f) => [f.id, f]));
  const flagOwners = owners(reg.entries, (e) => e.flags);
  const manifestKeys = Object.keys(manifest).filter((k) => !k.startsWith("$"));
  return [
    ...flags.flatMap((f) => {
      const by = flagOwners.get(f.id) ?? [];
      if (by.length === 0) return [`flags: ${f.id} is owned by no entry`];
      return by.length > 1 ? [`flags: ${f.id} is owned by ${by.length} entries (${[...by].sort().join(", ")})`] : [];
    }),
    ...reg.entries.flatMap((e) => [
      ...e.flags.filter((f) => !byId.has(f)).map((f) => `${e.id}: flag ${f} is not in shared/featureRegistry.ts`),
      ...(e.decision === "always_on" && e.flags.length > 0 ? [`${e.id}: an always_on entry cannot have flags`] : []),
      ...(e.decision === "release_flag" && e.flags.length === 0 ? [`${e.id}: a release_flag entry needs at least one flag`] : []),
      ...(e.decision === "excluded" ? e.flags.filter((f) => byId.get(f)?.v1_0).map((f) => `${e.id}: excluded, but flag ${f} is on in V1.0`) : []),
    ]),
    ...flags.flatMap((f) => {
      if (!Object.hasOwn(manifest, f.id)) return [`manifest: ${f.id} is missing from release/v1.0.features.json`];
      return manifest[f.id] === f.v1_0 ? [] : [`manifest: ${f.id} is ${String(manifest[f.id])} in release/v1.0.features.json but v1_0 is ${f.v1_0}`];
    }),
    ...manifestKeys.filter((k) => !byId.has(k)).map((k) => `manifest: ${k} is not in shared/featureRegistry.ts`),
  ];
}

function evidenceLinkProblems(reg: Registry, criteria: readonly string[], gates: readonly string[]): string[] {
  const knownCriteria = new Set(criteria);
  const knownGates = new Set(gates);
  return [
    ...accountedFor((id) => `ledger: ${id}`, "criteriaWithoutEntry", criteria, owners(reg.entries, (e) => e.ledgerCriteria), reg.criteriaWithoutEntry),
    ...accountedFor((id) => `gates: ${id}`, "gatesWithoutEntry", gates, owners(reg.entries, (e) => e.testGates), reg.gatesWithoutEntry),
    ...reg.entries.flatMap((e) => [
      ...e.ledgerCriteria.filter((c) => !knownCriteria.has(c)).map((c) => `${e.id}: ledger criterion ${c} is not in release/v1-evidence-ledger.json`),
      ...e.testGates.filter((g) => !knownGates.has(g)).map((g) => `${e.id}: test gate ${g} is not in release/test-gates.json`),
    ]),
  ];
}

function fileProblems(e: RegistryEntry, exists: (path: string) => boolean): string[] {
  return [
    ...e.implementation.filter((p) => !exists(p)).map((p) => `${e.id}: implementation ${p} does not exist`),
    ...e.tests.filter((p) => !TEST_FILE.test(p)).map((p) => `${e.id}: ${p} is not a test file`),
    ...e.tests.filter((p) => TEST_FILE.test(p) && !exists(p)).map((p) => `${e.id}: test ${p} does not exist`),
    ...(e.decision !== "excluded" && e.implementation.length === 0 && !e.notBuiltReason?.trim()
      ? [`${e.id}: an entry that is not excluded needs an implementation path`]
      : []),
    ...(e.implementation.length > 0 && e.notBuiltReason ? [`${e.id}: has an implementation and a notBuiltReason; keep one`] : []),
    ...(e.tests.length === 0 && !e.testGap?.trim() ? [`${e.id}: no tests and no testGap; state the gap or name the tests`] : []),
    ...(e.tests.length > 0 && e.testGap ? [`${e.id}: has tests and a testGap; keep one`] : []),
  ];
}

function reviewProblems(e: RegistryEntry): string[] {
  const r = e.clinicalReview;
  if (r.required) {
    return oneOf(REVIEWER_ROLES, r.reviewerRole) ? [] : [`${e.id}: clinicalReview.reviewerRole ${r.reviewerRole} is not one of ${REVIEWER_ROLES.join(", ")}`];
  }
  return r.reason?.trim() ? [] : [`${e.id}: clinicalReview.reason is required when no review is required`];
}

export function validateRegistry(reg: Registry, inputs: RegistryInputs): string[] {
  const spec = parseSpec(inputs.specText);
  return [
    ...structureProblems(reg),
    ...specProblems(reg, spec),
    ...flagProblems(reg, inputs.flags, inputs.manifest),
    ...evidenceLinkProblems(reg, inputs.criteria, inputs.gates),
    ...reg.entries.flatMap((e) => [...fileProblems(e, inputs.exists), ...reviewProblems(e)]),
  ];
}

const cell = (text: string) => text.replace(/\|/g, "\\|").replace(/\n/g, " ");

function gaps(e: RegistryEntry, ledger: LedgerSummary): string[] {
  const unproven = e.ledgerCriteria.filter((c) => (ledger[c]?.bestLevel ?? "none") === "none");
  return [
    ...(e.notBuiltReason ? [`- ${e.id}: not built: ${e.notBuiltReason}`] : []),
    ...(e.testGap ? [`- ${e.id}: test gap: ${e.testGap}`] : []),
    ...(e.ledgerCriteria.length === 0 ? [`- ${e.id}: no ledger criterion`] : []),
    ...(unproven.length > 0 ? [`- ${e.id}: ledger criteria with no passing evidence (${unproven.join(", ")})`] : []),
    ...(e.clinicalReview.required ? [`- ${e.id}: clinical review required (${e.clinicalReview.reviewerRole})`] : []),
  ];
}

/** The derived status view. Deterministic: entries sorted by id, no dates or times. */
export function renderStatus(reg: Registry, status: StatusInputs): string {
  const entries = [...reg.entries].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const v1 = new Map(status.flags.map((f) => [f.id, f.v1_0]));
  const rows = entries.map((e) => {
    const flags = e.flags.map((f) => `${f}: ${v1.get(f) ? "on" : "off"} in V1.0`).join("; ") || "—";
    const ledger =
      e.ledgerCriteria.map((c) => `${c} ${status.ledger[c]?.bestLevel ?? "none"} of ${status.ledger[c]?.requiredLevel ?? "?"}`).join("; ") || "—";
    const review = e.clinicalReview.required ? e.clinicalReview.reviewerRole : "not required";
    const tests = e.tests.length > 0 ? String(e.tests.length) : `0 (gap)`;
    return `| ${e.id} | ${e.class} | ${e.decision} | ${cell(flags)} | ${cell(ledger)} | ${tests} | ${review} | ${cell(e.title)} |`;
  });
  return [
    "# V1 validation status",
    "",
    "Generated from `release/v1-validation-registry.json` by `npm run render:v1-registry`; do not edit by hand.",
    "Release state is derived from `shared/featureRegistry.ts` and `release/v1-evidence-ledger.json`; nothing here",
    "approves a feature. Levels: L0 specified, L1 locally tested, L2 hosted CI, L3 staging or device, L4 accepted.",
    "",
    "| Id | Class | Decision | Flags | Ledger (best passing of required) | Tests | Clinical review | Title |",
    "|---|---|---|---|---|---|---|---|",
    ...rows,
    "",
    "## Unvalidated or incomplete",
    "",
    ...entries.flatMap((e) => gaps(e, status.ledger)),
    "",
  ].join("\n");
}

function summarizeLedger(ledger: Ledger): LedgerSummary {
  const rank = (l: Level) => LEVELS.indexOf(l);
  return Object.fromEntries(
    ledger.rows.map((r) => {
      const passing = r.evidence.filter((e) => e.result === "pass").map((e) => rank(e.level));
      return [r.id, { requiredLevel: r.requiredLevel, bestLevel: passing.length > 0 ? LEVELS[Math.max(...passing)] : "none" }];
    }),
  );
}

const readJson = <T>(root: string, path: string): T => JSON.parse(readFileSync(join(root, path), "utf8")) as T;

export async function loadRepo(root: string): Promise<{ registry: Registry; inputs: RegistryInputs; status: StatusInputs }> {
  const registry = readJson<Registry>(root, "release/v1-validation-registry.json");
  const { RELEASE_FEATURES } = await import("../shared/featureRegistry");
  const flags = RELEASE_FEATURES.map((f) => ({ id: f.id, v1_0: f.v1_0 }));
  const ledger = readJson<Ledger>(root, "release/v1-evidence-ledger.json");
  const gates = readJson<{ gates: { id: string }[] }>(root, "release/test-gates.json").gates.map((g) => g.id);
  return {
    registry,
    inputs: {
      specText: readFileSync(join(root, registry.spec), "utf8"),
      flags,
      manifest: readJson<Record<string, unknown>>(root, "release/v1.0.features.json"),
      criteria: ledger.rows.map((r) => r.id),
      gates,
      exists: (p) => existsSync(join(root, p)),
    },
    status: { flags, ledger: summarizeLedger(ledger) },
  };
}

async function main(): Promise<void> {
  const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
  const { registry, inputs, status } = await loadRepo(root);
  if (process.argv.includes("--render")) {
    const out = join(root, "docs/release/V1_VALIDATION_STATUS.md");
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, renderStatus(registry, status));
    console.log("render:v1-registry: wrote docs/release/V1_VALIDATION_STATUS.md");
    return;
  }
  const problems = validateRegistry(registry, inputs);
  for (const p of problems) console.error(`check:v1-registry: ${p}`);
  console.log(problems.length === 0 ? `check:v1-registry: OK (${registry.entries.length} entries)` : `check:v1-registry: ${problems.length} problem(s)`);
  process.exitCode = problems.length === 0 ? 0 : 1;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  main().catch((err: unknown) => {
    console.error(`check:v1-registry: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  });
}
