# Beta testing protocol (AUX-16)

## Goals

- Validate real caregiver + child flows before wider release.
- Capture accessibility and sensory feedback (calm vs playful themes).

## Cohort

- **Primary:** caregivers who already support AAC or structured communication.
- **Secondary:** educators or therapists invited by the caregiver (read-only dashboard access is future work; today one account per household).

## Session structure (suggested)

1. **Onboarding (15 min)** — Sign up, create child profile, set theme and complexity.
2. **Tablet (20 min)** — Child uses Talk / Learn / Play with observer taking notes.
3. **Assessment (15 min)** — Caregiver completes skill assessment; review Configuration recommendations.
4. **Dashboard (10 min)** — Review Overview and Logs; confirm events appear.
5. **Debrief** — Structured form: what worked, overload points, device/browser.

## Success criteria

- No data loss between sessions (with Postgres configured).
- Logs reflect tablet actions within expected delay.
- No blocking errors on supported browsers (latest Chrome/Safari/Edge).
- Caregiver `Overview` shows a weekly support plan driven by the latest skill assessment + recent session logs.
- `Diagnose` reflects the active child: checklist is stored per child profile, and the latest assessment snapshot is shown for that child.
- `POST /api/assessment/analyze` persists `aiSummary` to the latest skill assessment, and it appears on the caregiver dashboard.
- Onboarding is enforced: users are routed back to `/welcome` until onboarding is complete, and Home CTAs route to the correct next step.

## Privacy

- Use staging with synthetic data where possible.
- Do not record PHI in public issue trackers — use private channels.

## Behavioral learning (household beta)

When enabling ABC logging, recommendations, and care-plan apply for real families, follow **[deploy/runbooks/household-beta-behavior.md](../deploy/runbooks/household-beta-behavior.md)** (Postgres + Redis required, loader shadow soak, retention gate unsigned until clinical/legal sign-off).

## Feedback template

| Area | Question |
|------|----------|
| Auth | Was signup/login understandable? |
| Tablet | Could the child complete a communication intent without help? |
| Dashboard | Were charts/logs understandable? |
| Diagnose | Were disclaimers and links helpful without feeling clinical? |

---

Link smoke automation: **[INTEGRATION.md](./INTEGRATION.md)**.
