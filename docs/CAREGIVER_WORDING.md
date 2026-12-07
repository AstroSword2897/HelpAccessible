# Caregiver wording: no clinical categories, no unbacked claims

Status: proposed with PR "Caregiver wording: support-level labels, no AI analysis, Care guidance, no 'clinical
team'" (owner decision 2026-12-01, following the V1 status report; REMAINING_WORK_PLAN P0-10 copy part, plan 6.1).

## 1. Intended behaviour

| Where | Was | Now | Why |
|---|---|---|---|
| Skill assessment results, Configuration, Visit Packet, Care guidance "what we observed" | "Level 1 — Low amount of help" / "Level 2 — Moderate…" / "Level 3 — High…", with descriptions modelled on clinical severity levels ("Marked differences in social communication and flexibility") | "Lower day-to-day support" / "Moderate day-to-day support" / "Higher day-to-day support", each with a sentence saying what AuXel will do at that level | The assessment is a caregiver-reported setup tool (V1 scope), not a diagnosis or validated scoring. The internal Level 1–3 setting stays; it controls how much help the interface shows. |
| Skill assessment results | (only the component notice) | "These results come only from your answers. They are not a medical or professional assessment." above the result | Says plainly where the result comes from. |
| Skill assessment results | "Run AI analysis (free-response + scale)" and an "AI analysis summary" | Removed from the V1 interface | V1 describes a structured caregiver observation and setup flow, not an LLM assessment. The server endpoint is already off by default (`ASSESSMENT_AI_ANALYSIS`, A-8). |
| Caregiver navigation, page heading, sign-in hint | "Diagnose", "Diagnose & care navigation" | "Care guidance" | The product says it does not diagnose. The URL `/dashboard/diagnose` is unchanged so links and bookmarks keep working. |
| Overview, when suggestions await review | "Suggestions will appear here once our clinical team has reviewed them." | "No reviewed suggestions are available yet. You can still log moments and use your care plan." | No clinical team reviews suggestions today. |

The level descriptions say what changes in the app, nothing about the child:

- Lower: fewer prompts and a compact board with more choices on screen.
- Moderate: guided steps, a short instruction on Talk, and slightly larger tiles.
- Higher: step-by-step guidance, the most prompting, and the largest tiles.

## 2. Governance

- One module, `client/src/lib/supportLevelCopy.ts`, holds the labels and descriptions; the four screens that showed
  their own copies import it.
- `scripts/ci-banned-copy.mjs`: the "Diagnose" known violation stays only for the page's denial sentence.
- No server, scoring or level-mapping change.

## 3. Responsibilities

| Unit | Owns |
|---|---|
| `client/src/lib/supportLevelCopy.ts` | Support-level labels, descriptions, the "from your answers" sentence |
| `client/src/pages/assessment/SkillAssessment.tsx` | Results page (no AI analysis) |
| `client/src/components/layout/DashboardLayout.tsx`, `client/src/pages/dashboard/Diagnose.tsx` | "Care guidance" |
| `client/src/lib/caregiverGuidance.ts` | The empty-suggestions sentence |

## 4. Tests

- The results page shows "Moderate day-to-day support" and the "from your answers" sentence, and no "Level 2 —", no
  "amount of help", no AI analysis button.
- No screen shows "amount of help" (one module, imported everywhere).
- Navigation shows "Care guidance", not "Diagnose"; `/dashboard/diagnose` still opens it.
- The empty-suggestions message never mentions a clinical team.
