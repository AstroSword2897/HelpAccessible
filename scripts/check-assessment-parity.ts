#!/usr/bin/env npx tsx
/**
 * Assessment parity job — semantic dual representation check.
 * Exit 1 on any defect. Tags expected:legacy_no_item_capture vs defect.
 */
import { readFileSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { ASSESSMENT_RESPONSE_FORBIDDEN_COLUMNS } from "../shared/assessment/invariants";
import { FIXED_FORM_ITEMS } from "../shared/assessment/fixedForm";
import {
  computeSupportLevel,
  domainScoresFromAnswers,
} from "../shared/assessment/deterministicScoring";

type Diff = { tag: "expected" | "defect"; reason: string; detail?: string };

const diffs: Diff[] = [];

function note(tag: Diff["tag"], reason: string, detail?: string) {
  diffs.push({ tag, reason, detail });
}

function main() {
  // Schema invariant B: migration SQL must not define child_id on assessment_responses
  const mig = resolve("migrations/064_assessment_item_versioning.sql");
  if (!existsSync(mig)) {
    note("defect", "missing_migration_064");
  } else {
    const sql = readFileSync(mig, "utf8");
    if (!/CREATE TABLE IF NOT EXISTS assessment\.assessment_responses/.test(sql)) {
      note("defect", "missing_assessment_responses_ddl");
    }
    const block = sql.split("assessment.assessment_responses")[1]?.split(";")[0] ?? "";
    for (const col of ASSESSMENT_RESPONSE_FORBIDDEN_COLUMNS) {
      if (new RegExp(`\\b${col}\\b`, "i").test(block) && col.includes("child")) {
        note("defect", "invariant_b_child_column", col);
      }
    }
    if (!/Invariant B/.test(sql)) {
      note("defect", "missing_invariant_b_comment");
    }
  }

  if (FIXED_FORM_ITEMS.length !== 72) {
    note("defect", "catalog_count", String(FIXED_FORM_ITEMS.length));
  }

  // Catalog ↔ migration 064 seed codes must match 1:1
  if (existsSync(mig)) {
    const sql = readFileSync(mig, "utf8");
    const seeded = [...sql.matchAll(/'([a-z]+\.\d{2})'/g)].map((m) => m[1]!);
    const catalog = new Set(FIXED_FORM_ITEMS.map((i) => i.itemCode));
    const seedSet = new Set(seeded);
    if (seedSet.size !== 72 || catalog.size !== 72 || [...seedSet].some((c) => !catalog.has(c))) {
      note(
        "defect",
        "catalog_seed_mismatch",
        `seeded=${seedSet.size} catalog=${catalog.size}`,
      );
    } else {
      note("expected", "catalog_seed_match");
    }
  }

  // Golden recompute sanity (fixture)
  const answers: Record<string, number> = {};
  for (const it of FIXED_FORM_ITEMS) {
    const [domain, n] = it.itemCode.split(".");
    answers[`${domain}-${Number(n) - 1}`] = 2;
  }
  const scores = domainScoresFromAnswers(answers);
  const support = computeSupportLevel(scores);
  if (support !== 2) {
    note("defect", "recompute_fixture_support", String(support));
  } else {
    note("expected", "recompute_fixture_ok");
  }

  // Without DATABASE_URL, report legacy placeholder
  if (!process.env.DATABASE_URL) {
    note("expected", "legacy_no_item_capture", "DATABASE_URL unset — skipped live row counts");
  }

  const outDir = resolve("docs/assessment/reports");
  mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10);
  const report = {
    date: stamp,
    diffs,
    defects: diffs.filter((d) => d.tag === "defect"),
  };
  writeFileSync(resolve(outDir, `PARITY_${stamp}.json`), JSON.stringify(report, null, 2));

  const defects = report.defects;
  console.log(`assessment-parity: ${diffs.length} notes, ${defects.length} defects`);
  for (const d of diffs) {
    console.log(`  ${d.tag}:${d.reason}${d.detail ? ` ${d.detail}` : ""}`);
  }
  if (defects.length) process.exit(1);
}

main();
