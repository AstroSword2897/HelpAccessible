# Is the adaptive engine bidirectional? (2026-12-21, on the ADP-2 code)

**Question (owner):** "analyze the adaptive engine and make sure it is truly bidirectional". In other words, can every
value, and the help level the child sees, go both up and down?

**Method:**
- **Read** the reducer, reconcile, metrics, policies and the instructional-safety gate.
- **Simulate** with the real engine under production flags (`server/adaptiveEngine.bidirectional.test.ts`, plus a
  scratch run). Three children were run: support level 3 with answers of 1, level 2 with 2s, and level 1 with 3s.
  Each went through 10 Talk taps, 3 distress tiles, a calm break, 6 taps, a new session and 4 taps.
- **Scope:** this is engineering behaviour, not clinical validity.

## 1. Each value
| Value | Goes up with | Goes down with | Both ways? |
|---|---|---|---|
| communicationAccess | Talk tap +0.08; correct Learn answer +0.02 | wrong Learn answer −0.01; a new assessment | **Yes, but in V1 effectively up only.** Learn is out of V1, so after Talk use it only falls when the caregiver reassesses |
| regulationStability | Talk tap +0.03; calm break in +0.05 and out +0.10; correct answers | distress / overload −0.2 × reading; wrong answers | **Yes** |
| sensoryLoad (each channel) | an overload reading (only ever raises, ADP-2) | each Talk tap −0.05; new session −0.3; calm break exit −0.3 | **Yes** |
| interactionTolerance | calm break exit +0.05 | game start −0.02; overload −0.15 × reading | **Yes** |
| transitionReadiness | new session +0.05; calm break in +0.08 and out +0.14 | prompt start −0.08; mode switch −0.02 | **Yes** |
| sessionDemand | prompt or game start; overload | completions, breaks, Stop, calm breaks; a new session resets it to 0.2 | **Yes** |
| executiveFunctionSupportNeed | prompt start +0.04 | **nothing during use**; only a new assessment | **No: a one-way ratchet while in use** |
| presentationPacePreset | caregiver complexity | caregiver complexity | **Not by use:** set by the caregiver only, by design ("not ability") |
| aacCommunicationGain | each Talk tap | never | **Up only, by design** (ADP-2: earned Talk progress is kept) |

## 2. The help level the child sees
`supportLevelUi` moves at most one step from the assessed level.

| Child | Result in the simulation | Both ways? |
|---|---|---|
| Level 2 (middle answers) | Fades to 1 after 3 Talk taps; back to 2 after one distress tile; fades again on entering a calm break | **Yes** |
| Level 1 (answers of 3) | Stays at 1 for 5 distress tiles; rises to 2 at the 6th, when the minimal screen starts; returns to 1 after a calm break and Talk | **Yes** |
| Level 3 (answers of 1) | **Never changes.** It can't rise (already the most help), and it can't fade from use | **No** |

**Why a level-3 child can't fade.** Fading needs a session load ≤ 0.5. The load is the average of sessionDemand,
executiveFunctionSupportNeed and (1 − pace):
- executiveFunctionSupportNeed is 1.0 for answer 1, and nothing in use lowers it;
- pace is 1/3, set by the caregiver.

Even with sessionDemand at 0, the load is (0 + 1 + 0.667) / 3 = 0.56. Help for this child changes only when the
caregiver raises complexity or a new assessment is saved.

## 3. In production, which "more help" signals actually reach the child
- **The instructional-safety gate applies only some rule actions automatically.** Single focus
  (`stability-low-regulation`) and transition gating (`stability-low-transition-readiness`) are auto-landscape
  actions: they apply only with `INSTRUCTIONAL_AUTO_LANDSCAPE` (pilot). In the golden, no case in any configuration
  shows them on.
- **So in production, help rises through four things:**
  - communication success ≤ 0.35;
  - session load ≥ 0.7;
  - stability ≤ 0.35;
  - the minimal screen (low density), which starts when regulationStability < 0.2 or sensory load ≥ 0.85.
- **The choice rule.** `support-high-executive-need` is auto-approved as the "choice_making" strategy ("Choice count
  stayed at the caregiver floor"). It gives a level-3 child **4** choices in Learn and My World, while a level-2 child
  gets 3. Talk always shows every tile.

## 4. Questions for the owner
| # | Finding | Question |
|---|---|---|
| B1 | executiveFunctionSupportNeed only rises during use (prompt start +0.04) and falls only on a new assessment | Should finished prompts, or calm Talk use, lower it a little, so it can go both ways? |
| B2 | A level-3 child's help never fades from use (§2) | Should a level-3 child be able to fade to level 2 from use, or is "caregiver or reassessment only" the intended safeguard? |
| B3 | In V1, communicationAccess only rises from Talk; nothing in V1 lowers it during use | Is that intended (it measures access, and a tap is evidence)? Or should something, such as repeated distress, lower it? |
| B4 | The choice rule gives the highest-need child the most choices (4 against 3 at level 2) | Is "choice_making" meant to raise choices for high executive-function need, or should the rule cap them? This belongs to AV-02 |

## 5. Evidence
- `server/adaptiveEngine.bidirectional.test.ts` checks, through the real engine:
  - level 2 fades, returns and fades again;
  - level 1 rises with distress and returns.

  Its mutation checks: 4 of 4 caught (fade threshold, distress drop, calm-break gain, help never rising).
- The step-by-step tables in §2 come from a scratch run of the same engine calls; it is not committed.
