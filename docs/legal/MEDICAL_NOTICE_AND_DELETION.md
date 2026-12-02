# Medical-professional notice and account-deletion confirmation

Status: proposed with PR "medical notice + deletion confirmation" (owner request 2026-11-25). **The notice wording
needs review by the company's lawyer before release.** A notice in the product helps set expectations; whether it
limits liability depends on the terms of service and local law, which this PR does not change.

## 1. Intended behaviour

### 1.1 Medical-professional notice (on use of the product and on each component)

One module, `shared/legal/medicalNotice.ts`, holds every sentence, so a lawyer's edit is one change.

| Where | What the person sees |
|---|---|
| Every caregiver and therapist page (dashboard layout footer) | The full notice: AuXel is a support tool, not medical care; it does not diagnose or treat; check with a qualified professional (a doctor, BCBA, speech-language pathologist or therapist) before relying on anything in it for a child's health, behaviour, communication or safety; decisions about care stay with the family and their professionals, and AuXel isn't responsible for decisions made using it; in an emergency, call 911 or the local emergency number |
| Sign-up | The short notice, above "Create account" |
| Onboarding | The acknowledgement checkbox names the notice: not medical or emergency care, and check with a qualified professional; the expandable note shows the full notice |
| Each clinical-adjacent component | One line for that component, above or beside it: suggestions and the care plan ("This week"), the skill assessment results, Progress, the Visit Packet, therapist reviews (caregiver side), outcome reports ("How did it go?") |

The child's tablet shows no legal text: it is the child's communication screen, and the caregiver has already
acknowledged the notice.

### 1.2 Account deletion: "Are you sure?"

After the password and the typed DELETE, "Delete my account" no longer deletes at once. It opens an
**"Are you sure?"** panel (an alert dialog) that says, in plain words, what will happen for this person's role, and
offers **"Yes, delete my account"** or **"Keep my account"**. Only "Yes" deletes.

Caregiver:
- Your account and sign-in are removed.
- Every child profile on your account is deleted, with everything recorded for them: Talk history, activity logs,
  behaviour notes, care plans and their check-ins, "How did it go?" reports, therapist reviews and requests, voice
  samples, pronunciation fixes and settings.
- Therapists linked to your children lose access straight away.
- This can't be undone. If you need a record, print or save the Visit Packet first.
- Copies in backups are removed as those backups expire.

Therapist:
- Your account and your access to every linked child are removed.
- Families keep their children's records, but the reviews you wrote for them are deleted too (owner rule
  2026-10-16: no row survives the therapist it names).
- This can't be undone. Copies in backups are removed as those backups expire.

## 2. Governance

- Copy lives only in `shared/legal/medicalNotice.ts` and `client/src/components/account/deletionConsequences.ts`;
  tests pin it, so a change is deliberate.
- No server change: the deletion request and its password check are unchanged; the confirmation is a client step.
- The synthetics journey `caregiver.delete_account` confirms in the new panel.

## 3. Responsibilities

| Unit | Owns |
|---|---|
| `shared/legal/medicalNotice.ts` | Every notice sentence |
| `client/src/components/legal/MedicalNotice.tsx` | Full (footer) and one-line (component) rendering |
| `client/src/components/account/deletionConsequences.ts` | What deleting means, per role |
| `client/src/components/account/DeleteAccountSection.tsx` | The form and the "Are you sure?" step |
