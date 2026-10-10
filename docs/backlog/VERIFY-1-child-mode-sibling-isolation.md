# VERIFY-1: a child-mode tablet must only reach the child it is locked to

_Tier A (authorization, child data). Branch `fix/verify-1-child-mode-pinning` from `origin/main`
@ `a6e4ce5`. Plan: ACTIVE PLAN, Step 1, item 1._

## 1. Problem (reproduced 2026-10-10)

A tablet in child mode is locked to one child (`req.childMode.childId`). It still carries the
caregiver's session and role, so `assertOwnsChild` / `assertChildAccess` let it reach **any
child the caregiver owns**.

The rule in `.claude/review-rules.md` says child-mode routes must use the child pinned to the
session, never a client-supplied id. Only the Playtime session, world-state and settings routes
followed it.

**Audit:** tablet locked to child A; each allowlisted route called with sibling B's id; real
session middleware and gate (`server/security/childModeSiblingIsolation.test.ts` on `a6e4ce5`).

| Result | Routes |
|---|---|
| **Read B's data (200)** | `GET /api/communication/voice-sample` (B's recording bytes); `GET /api/child-profile`; `GET /api/prompts`; `GET /api/adaptive/state`, `/history`; `GET /api/parental-controls/usage/status`; `GET /api/learn-and-play/stars`, `/projection`, `/theme-resolution`; `GET /api/play-comm/support-plans/:childId`; `GET /api/play-comm/events/functional-support` |
| **Changed B's data (200/201)** | `PUT /api/child-profile` (B's avatar changed); `POST /api/session-logs` (log stored under B); `POST /api/parental-controls/usage` (B's screen time counted); `POST /api/voice/prepare-speakable` |
| Already pinned (403) | Playtime session routes; `GET /api/learn-and-play/world-state`; settings child-view (answers for A) |
| Not determined (rejected earlier for another reason) | tablet events, behavior events, adaptive event, usage grant (400 validation); voice speak (consent 403); AAC tablet events (service off) |

**Second path, with no client id at all.** When `childId` is omitted, handlers use
`resolveChildId`, which returns the caregiver's **first** child (`attachDefaultChildId`). A
tablet locked to a younger sibling is then served the first child's data.

## 2. Intended behaviour

1. **At the gate, before any handler.** For a session in child mode, on any allowlisted route,
   every child id the request names must equal the pinned child; otherwise 403
   `{ error: { code: "CHILD_MODE_LOCKED", message: "This device is locked to a different child." } }`.
   - The ids checked: query `childId`, JSON body `childId`, and a `:childId` path segment.
   - A repeated query value, or a value that isn't an integer, counts as a different child.
2. **Default child.** In child mode, `resolveChildId` returns the pinned child, never the
   caregiver's first child.
3. **Unchanged:**
   - sessions not in child mode;
   - the allowlist itself;
   - per-handler `assertChildModeChild` calls (kept as defence in depth);
   - all non-child-mode authorization.

## 3. Governance

- `.claude/review-rules.md` (child-mode pinning; cross-family is a blocker, and this is the
  same-family equivalent).
- Fail closed: an ambiguous or malformed id is refused, not resolved.
- No change to what a caregiver session (not in child mode) can do.

## 4. Responsibilities

| Unit | Responsibility |
|---|---|
| `childModeGate` (`server/security/childModeGate.ts`) | Allowlist check (unchanged), then the pinned-child check for query, body and path ids. Single enforcement point for every current and future allowlisted route |
| `requestedChildIds` (new, same file) | Collects the child ids a request names, from query, body and the matched `:childId` path segment |
| `resolveChildId` (`server/routes/httpContext.ts`) | In child mode, returns `req.childMode.childId`; otherwise the existing default |
| `assertChildModeChild` | Unchanged; still used by handlers as a second check |

## 5. Tests (red on `a6e4ce5`)

`server/security/childModeSiblingIsolation.test.ts`:
- every probe in §1 with sibling B's id → 403 other-child body;
- the same probes with A's own id → never the other-child 403 (no over-blocking);
- with no `childId`, `GET /api/child-profile` returns A even though B is the caregiver's first
  child.

`server/security/childModeGate.test.ts`:
- unit cases for a repeated query id, a non-integer id and a `:childId` path segment.

**Mutations to check:**
- remove the gate check → the sibling probes fail;
- remove the `resolveChildId` change → the default-child test fails.

## 6. Evidence (2026-10-10, local)

| Check | Result |
|---|---|
| New tests on `a6e4ce5` | **5 failed, 20 passed:** the sibling audit (the leaks in §1), the default-child test (got B, the first child), and 3 gate unit cases. "Own id not over-blocked" passed, as expected before the fix |
| After the fix | **25 passed.** Every sibling probe gets 403 other-child; no own-id probe is refused; a missing id resolves to A |
| Mutation: gate check disabled | 3 tests fail |
| Mutation: `resolveChildId` change removed | 1 test fails (the default-child test) |
| Full unit suite | 1 failure on the first run: `playtimeChildView.test.ts` pinned the old "swap a sibling id for the pinned child" behaviour. Updated deliberately (see below). After that: child-mode, security and child-view suites 135/135 |
| Typecheck | `npm run check` exit 0 |

**Deliberate contract change.** `GET /api/playtime/settings/child-view` used to answer a sibling
id with the pinned child's settings (200). It now gets the same 403 as every other route.
- The tablet enters child mode with the child it then uses (`ChildTablet.tsx:157`), so it never
  sends another child's id.
- The only client path that could was the Playtime child switcher, which is off in V1 and was
  the source of the leaks above.

**Probes now refused at the gate** (previously stopped earlier by validation, so not determined):
tablet events, behavior events, adaptive event, usage grant, voice speak, and AAC tablet events.
The gate runs before validation, so these are covered too.
