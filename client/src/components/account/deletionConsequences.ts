/**
 * What deleting an account does, in plain words, per role (docs/legal/MEDICAL_NOTICE_AND_DELETION.md §1.2). Shown in
 * the "Are you sure?" step before anything is deleted. Matches server/storage/db/accountDeletion.ts.
 */
export type DeletingRole = "caregiver" | "therapist";

export const DELETION_CONSEQUENCES: Readonly<Record<DeletingRole, readonly string[]>> = {
  caregiver: [
    "Your account and sign-in are removed.",
    "Every child profile on your account is deleted, with everything recorded for them: Talk history, activity logs, behaviour notes, care plans and their check-ins, \"How did it go?\" reports, therapist reviews and requests, voice samples, pronunciation fixes and settings.",
    "Therapists linked to your children lose access straight away.",
    "This can't be undone. If you need a record, print or save the Visit Packet first.",
    "Copies in our backups are removed as those backups expire.",
  ],
  therapist: [
    "Your account and your access to every linked child are removed.",
    "Families keep their children's records, but the reviews you wrote for them are deleted too.",
    "This can't be undone. Copies in our backups are removed as those backups expire.",
  ],
};
