# RAG-4: Evidence review packets for BCBA sign-off of the BLM rules

**Status:** Ticket doc (2026-10-16). Owner decision: **RAG prepares, a BCBA signs.** Depends on RAG-1
(retrieval and E1-E3) and on recorded source permission (plan E.9; Autism Speaks first).
**Gate:** BLM-1 (`npm run check:blm-evidence`).

## 1. Problem

Every live row of `docs/behavior-evidence-map.md` needs BCBA sign-off before production, and none has it.
Reviewing 9 pattern→intervention rules against the literature by hand is slow, and a sign-off with no
record of what was read is weak evidence.

## 2. Intended behaviour

- For each live evidence-map row (pattern → its interventions), an offline command
  (`npx tsx scripts/rag-review-packet.ts`, never an HTTP route) uses RAG-1 retrieval to build a **review
  packet**:
  - the rule as the BLM applies it (pattern, interventions, base priority, cooldown, contraindications,
    blocked-when patterns, rule-set version);
  - the passages each permitted source holds for the pattern and each intervention, with citation
    (source, section, date, URL, limitations), Autism Speaks first;
  - cautions (E2) and gaps (E3: "no source evidence");
  - a provenance header: corpus version, retrieval settings, generated at, and the git SHA.
- The packet is a file under `docs/rag/review-packets/<rulesetVersion>/<patternId>.md`. It is evidence for
  the reviewer, not a decision. It never states that a rule is approved.
- **A BCBA reads the packet and signs.** The evidence-map row records:
  - `ragReview`: the packet path and corpus version;
  - `clinicianSignOff`: the BCBA's name and credential number;
  - `lastReviewed`: the date.

  Only a person fills `clinicianSignOff`; no command writes it.
- `check:blm-evidence` passes a live row only when both a packet and a human sign-off are recorded for the
  current rule-set version. A rule change (new `RULESET_VERSION`) makes the row due for review again.
- No packet is presented to caregivers as clinical validation (`v1_intel` §7.6).

## 3. Governance

- Retrieval follows RAG-1: only human-approved tags, only sources with permission `granted`, no external
  calls, no LLM.
- Nothing from Autism Speaks is ingested before written permission is recorded. Until then, packets can
  use only other permitted sources, and the packet says so.
- RAG never changes the rule. A reviewer who disagrees changes the rule through the normal walled-code
  process, which bumps the rule-set version.

## 4. Responsibilities

| Unit | Responsibility |
|---|---|
| `scripts/rag-review-packet.ts` | Build one packet per live row from RAG-1 retrieval |
| `docs/behavior-evidence-map.md` | Add `ragReview` column; `clinicianSignOff` and `lastReviewed` filled by the BCBA |
| `scripts/check-blm-evidence.ts` | Require a packet and a human sign-off for the current rule-set version |

## 5. Tests

1. Packets are deterministic for the same corpus and rule-set version.
2. A packet never contains the words "approved" or "signed" as a claim, and never writes to the map.
3. A source without granted permission contributes nothing.
4. The check fails with a packet but no sign-off, fails with a sign-off but no packet, fails when the
   rule-set version changed since the sign-off, and passes with both for the current version.

## 6. Open

- Which BCBA reviews, and how their credential is recorded.
- Written permission from Autism Speaks (plan §12).
