# V1-11: the welcome page's caregiver destinations ask for the PIN

## 1. Problem
- The welcome page (`/welcome`) has "Other destinations": Run skill assessment, Configure tablet, Go to dashboard and
  Skip for now.
- "Configure tablet" opens `/dashboard/config`. "Go to dashboard" and "Skip for now" open `/dashboard`.
- None of them asks for the caregiver PIN. The home page's "Open dashboard" already does, when the caregiver has
  turned on "Require this PIN to leave the child tablet" (`pinLockEnabled`).
- So on a tablet left on the welcome page, a child can reach the caregiver pages that the home page protects.
- While Child Mode is on, the welcome page is already covered by the Child Mode lock screen (`ProtectedRoute`). This
  gap is the time when Child Mode is off.

## 2. What the owner asked (2026-12-22)
"Require the pin for these as well buttons there to access those destinations": Configure tablet and Go to
dashboard.

## 3. Intended behaviour
1. **Which buttons:** Run skill assessment, Configure tablet, Go to dashboard, and **Skip for now**.
   - Skip lands on the dashboard too, so leaving it open would undo the other two.
   - Run skill assessment was added by the owner on 2026-12-22: the assessment is a caregiver task.
2. **When the PIN is asked:** with the same rule as the home page's "Open dashboard":
   - the caregiver's `pinLockEnabled` is on; or
   - the PIN settings are still loading or couldn't be read (fail closed).
3. **How:** pressing one of these buttons first opens the caregiver PIN prompt (`PinExitModal`), with the text
   "Enter the PIN to open the dashboard", "… to open Configuration" or "… to start the skill assessment". Only after a correct PIN does the page save the
   setup and go to the chosen page.
   - Cancel closes the prompt and stays on the welcome page; nothing is saved.
   - A wrong PIN uses the same tries, lockout and "Forgot your PIN?" as every other PIN prompt (PIN-1, where merged).
4. **Unchanged:**
   - "Open child tablet" never asks: the tablet is the child's side.
   - With `pinLockEnabled` off, the buttons work as before.
   - The consent check still comes first: without the consent box ticked, the buttons show "Please confirm", as
     before, and no PIN prompt opens.

## 4. Rules this keeps
- The PIN is checked by the server (`POST /api/parental-controls/pin/verify`). The browser never compares PINs.
- This is a gate in the screen, like the home page's. A caregiver session can still type a dashboard address directly.
  The server-side lock for a child's use is Child Mode, which this doesn't change.
- No server, schema or data change.

## 5. Responsibilities
- `client/src/pages/Onboarding.tsx`: decides whether a destination needs the PIN, and opens the prompt before
  `finishSetup` / skip.
- `client/src/pages/child/tablet/PinExitModal.tsx`: unchanged; prompts and verifies.
- `client/src/hooks/use-parental-controls.ts`: unchanged; supplies `pinLockEnabled`.

## 6. Tests (written first)
`client/src/pages/Onboarding.pin.test.tsx`:
- With the PIN lock on: Run skill assessment, Configure tablet, Go to dashboard and Skip for now each open the PIN
  prompt. They don't
  navigate, and they don't save the setup before the PIN is right.
- A correct PIN then saves and goes to the chosen page. The navigation target is checked, and the verify request was
  made.
- A wrong PIN stays on the page, with no save and no navigation.
- Cancel closes the prompt, with no save and no navigation.
- With the PIN lock off, the buttons go straight on, with no prompt (the old behaviour).
- While the PIN settings fail to load, the prompt opens (fail closed).
- "Open child tablet" never opens the prompt.
