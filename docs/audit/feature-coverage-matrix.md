# AuXel V1: what each feature must do, and whether it's proven

**Updated:** 2026-10-27. **Code:** `integrate/v1-batch`, HEAD `4ff0a06` plus the uncommitted fixes on the execution
board (`release/v1-execution-board.json`, rows marked `in_progress`).

**Proof level:** everything below is local (L1). Nothing has hosted-CI, staging or device proof yet.
**Latest full run:** unit 5,527 pass, Postgres system 88 pass (7 TLS drills skip), `auth-service` 38 pass.

**How a feature was exercised:**
- **U:** unit tests;
- **S:** Postgres system tests;
- **J:** synthetic journey in a real browser;
- **H:** real HTTP against the local app;
- **M:** a person checking in the browser;
- **C:** repository check.

**What the statuses mean:**
- **Proven:** it does what it must, and that's tested.
- **Partly proven:** some of it isn't tested yet, or only in memory.
- **Not proven:** something it must do fails or isn't tested.
- **Can't test here:** the reason is given.

| Feature | What it must do | Proven by | Status | What's still open |
|---|---|---|---|---|
| **F1 Talk** | Works offline and at cold start; speech failure never blocks it; needs no recommendation service; help and support words work on a locked tablet; the tablet acts only for its own child; no request to outside hosts | U (tablet, voice deadlines, child-mode gate); J Talk journeys; M calm break; C no third-party hosts (D-2) | **Partly proven** | A locked tablet reaching a sibling's data is fixed on the branch but not merged (AUDIT-022, D-5). **Can't test here:** cold start on a device (no native app, 4.1); voice journeys (no voice service) |
| **F2 Records** (ABC, care plan, outcomes, therapist access) | Caregivers create and read their own records; a linked therapist reads only; every route checks access; an ABC entry keeps the time it happened | U (indirect ids, export, ABC time range); S (closed loop, therapist summary); J ABC, care plan, visit packet, therapist; H every caregiver GET (36): 403 for another family's child, 401 signed out; M ABC time (D-14) | **Proven** | 140 API paths missing conformance rows (1.2, unchanged since 4ff0a06); no dedicated linked-therapist test (1.8) |
| **F3 BLM** | Same data, same patterns and scores, every time; no claims of cause or diagnosis | U (conformance, rule fingerprint, pipeline); C banned words | **Proven** | The two "data gap" patterns give the caregiver no step to take (AUDIT-030, needs a BCBA) |
| **F4 Suggestions** | Only approved ideas, or an honest "nothing yet"; plain words and a reason a caregiver understands; every step doable | U (gate, signed pairs, card wording, goal wording 1.1.0); J recommendations; M Overview cards | **Partly proven** | BCBA must review the new goal wording (D-31). Ties fall back to insertion order (no test). "What's next" card waits on A-16 (D-16) |
| **F5 Source evidence (RAG)** | Permitted sources only; retrieval by BLM ids; E1–E3 labels; never decides; off, failed or empty changes nothing | U (rag, weights, feedback route) | **Not proven** | **Not connected:** the BLM never calls it, the corpus is empty (0 sources, 0 passages), and there's no ingest command (owner chose to wait, D-30). **Can't test here:** real sources (no Autism Speaks permission); evaluation (needs a clinician) |
| **F6 Safety gate** | Only signed pairs go live; ideas needing a switched-off feature are refused; fails closed | U (signed pairs incl. strict revocation, gate, feature availability); C `check:blm-evidence` | **Proven** (behaviour) / **Can't test here** (content) | 0 pairs signed, so production shows no suggestions until a BCBA signs (2.1b) |
| **F7 Feedback loop** | Feedback per idea; help when an idea stalls; evidence marks only reorder passages | U (rule effectiveness, weights, feedback route); J complete an idea | **Partly proven** | 4 surviving mutations in rule effectiveness (D-20); weights job runs with RAG off (D-21) |
| **F8 Crisis** | A help request always reaches the caregiver; banner behaves as specified; never says "call 911"; names the pattern; never claims prediction; test households send no email | U (routes, alerts, banner, copy, email over SMTP); J SOS; M banner | **Partly proven** | Real caregiver addresses need a verified Mailgun domain (D-10). Retry and reminder side effects (D-19) |
| **F9 Accounts and privacy** | Safe sign-in and reset; password change signs out other sessions; rate limit can't be steered; invite tokens hashed; deletion complete; nothing sent to outside hosts | U (password change, forwarded-for, invite tokens, auth-service); S (deletion, TLS drill skipped); H sessions, invites, deletion; J sign-up, reset, delete; C egress | **Partly proven** | Deletion gaps in `V1_DATA_GOVERNANCE.md` §2 (aac copies, voice embeddings, stream copies, restore). TLS drill needs TLS Postgres (hosted job) |
| **F10 Accessibility** | Stated targets; pinch-zoom; contrast; target size | Lighthouse on 4 screens (90–94); J login | **Partly proven** | Colour contrast fails (D-28); no device checks yet |
| **F11 Release control** | Unfinished features provably off; manifest matches; tracked artifact | C `release:manifest` (a flipped flag fails it); J V1 exclusions; C ledger; U the five gating tests | **Partly proven** | Build-time exclusion waits on 3.11. Hosted CI not running (0.0) |

## Not exercised here, and why
| Area | Why |
|---|---|
| Hosted CI (all L2 proof) | `gh auth login` not done (0.0) |
| Grafana, Loki, Prometheus | Docker Desktop isn't running (D-18). The app's own structured log was read instead |
| Staging, load tests | No staging yet (3.1–3.3); k6 not installed |
| Native app, offline cold start | Not built (4.1) |
| Voice service | Not running locally |
| Learn & Play | Off in V1 (A-2); its journeys are correctly blocked |
| Real RAG sources | No written permission yet |
