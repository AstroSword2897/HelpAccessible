/**
 * 1.3a (docs/backlog/SYN-2-synthetic-personas.md): links the synthetic therapist persona to a pool caregiver's child,
 * read-only, the way an accepted invite does (`storage.acceptTherapistInvite`, as POST /api/therapist/invites/accept).
 *
 * The invite routes refuse synthetic accounts and send the token only by email; provisioning does not go through them.
 * SEC-2: it links only the two pool slots, and only when both are synthetic addresses with the expected roles, so it can
 * never give a real account access to a child. The invite row is accepted at once and holds only the hash of a token
 * that is thrown away: nothing it stores can be redeemed.
 */
import { SYNTHETIC_THERAPIST_LINK } from "@shared/synthetics/pool";
import { isSyntheticEmail } from "@shared/synthetics/email";
import type { IStorage } from "../storage/types";
import { generateInviteToken } from "../therapistAuth";

const LINK_DAYS = 365;
const INVITE_DAYS = 1;
const DAY_MS = 24 * 60 * 60 * 1000;

export async function ensureSyntheticTherapistLink(storage: IStorage): Promise<{ created: boolean; childId: number }> {
  const therapistRow = await storage.getSyntheticAccountByPublicId(SYNTHETIC_THERAPIST_LINK.therapist);
  const caregiverRow = await storage.getSyntheticAccountByPublicId(SYNTHETIC_THERAPIST_LINK.caregiver);
  if (!therapistRow || !caregiverRow) throw new Error("synthetic therapist link: provision the pool first");
  const [therapist, caregiver] = [await storage.getUserById(therapistRow.userId), await storage.getUserById(caregiverRow.userId)];
  if (therapist?.role !== "therapist" || caregiver?.role !== "caregiver") {
    throw new Error("synthetic therapist link: the pool slots do not hold a therapist and a caregiver");
  }
  if (!isSyntheticEmail(therapist.email) || !isSyntheticEmail(caregiver.email)) {
    throw new Error("synthetic therapist link: refused, both accounts must be synthetic addresses");
  }
  const [child] = await storage.getChildProfilesByUserId(caregiver.id);
  if (!child) throw new Error("synthetic therapist link: the caregiver has no child");

  const existing = await storage.getTherapistChildLink(therapist.id, child.id);
  if (existing && existing.status === "active") return { created: false, childId: child.id };

  const { tokenHash } = generateInviteToken(); // the token itself is discarded here
  const invite = await storage.createTherapistInvite({
    tokenHash,
    caregiverId: caregiver.id,
    childId: child.id,
    inviteeEmail: therapist.email,
    expiresAt: new Date(Date.now() + INVITE_DAYS * DAY_MS),
  });
  const link = await storage.acceptTherapistInvite({
    inviteId: invite.id,
    therapistId: therapist.id,
    childId: child.id,
    caregiverId: caregiver.id,
    linkExpiresAt: new Date(Date.now() + LINK_DAYS * DAY_MS),
  });
  if (!link) throw new Error("synthetic therapist link: the invite could not be accepted");
  return { created: true, childId: child.id };
}
