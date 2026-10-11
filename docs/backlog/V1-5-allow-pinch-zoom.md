# V1-5: allow pinch-zoom (remove `maximum-scale=1`)

_Tier B (accessibility). Branch `fix/v1-5-allow-zoom` from `origin/main` @ `a6e4ce5`. Plan:
ACTIVE PLAN, Step 2 ("Remove `maximum-scale=1`"); F0.5 accessibility requirements._

## 1. Problem

- `client/index.html` sets `<meta name="viewport" content="width=device-width, initial-scale=1.0,
  maximum-scale=1">`. That stops users zooming the page on mobile browsers that honour it.
- This fails WCAG 2.2 SC 1.4.4 (Resize Text) and the "don't disable zoom" guidance.
- Caregivers and older children with low vision can't enlarge the Talk board, the PIN pad or the
  dashboard.
- Nothing else in the client sets the viewport (grep 2026-10-10).

## 2. Intended behaviour

- The viewport is `width=device-width, initial-scale=1`, with no `maximum-scale`, no
  `minimum-scale` and no `user-scalable=no`.
- Layout is unchanged at the default scale.

**Known side effect, to check on devices (Step 10):** iOS Safari zooms in when an input with font
size under 16 px gets focus. That's a usability annoyance, not a block. It can be addressed later
with 16 px inputs on small screens, if device testing shows it matters.

## 3. Governance

`.claude/review-rules.md` accessibility; WCAG 2.2 SC 1.4.4 and 1.4.10.

## 4. Responsibilities

| Unit | Responsibility |
|---|---|
| `client/index.html` | Viewport without zoom limits |
| `client/indexHtml.viewport.test.ts` (new) | Fails if a zoom limit comes back |

## 5. Tests

- The viewport meta exists and has `width=device-width`.
- It has no `maximum-scale`, no `minimum-scale` and no `user-scalable=no` / `0`.
- Red before the fix.

## 6. Evidence (2026-10-10)

**Status:** Confirmed defect, fixed.

- **Red before:** `client/indexHtml.viewport.test.ts` "never limits zoom" failed against
  `maximum-scale=1`. **Green after:** 2/2.
- **Mutation:** putting `maximum-scale=1` back is the red state above.
- **Local CI mirror (`ci.yml`):** 22/23 steps passed at `5760aa6`.
  - The unit step's tests all passed (322 files, 4481 tests), but 4 test files never started: the
    worker timed out while the machine was heavily loaded (load average 40+ from a simulator dyld
    cache rebuild and a parallel synthetic run).
  - Those 4 files (`quietMode`, `requestContext`, `voiceAnalyticsSchema`, `childModeGate`) were
    then run on their own: 48/48 passed.
- **Extra jobs:** 10/10, with Semgrep 0 findings.
- **Not verified:** zooming on real devices, and the iOS Safari input auto-zoom side effect (Step 10).
