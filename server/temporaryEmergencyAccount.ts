/**
 * TEMPORARY EMERGENCY ACCESS — DELETE THIS FILE WHEN PASSWORD RESET EMAIL IS WORKING.
 *
 * TODO(REMOVE): Delete `server/temporaryEmergencyAccount.ts` and its call in `server/routes.ts`
 * once Mailgun/password recovery is operational again.
 *
 * Added 2026-02-24 to restore caregiver access for a forgotten-password account while email
 * delivery remains unavailable.
 */
import { hashPassword } from "./auth";
import { storage } from "./storage";

export const TEMPORARY_EMERGENCY_ACCOUNT = {
  email: "bcnani24@gmail.com",
  password: "d5fnhk7PitmLXVR1nLeU",
  name: "Bhargava Cherukupalli",
} as const;

export async function ensureTemporaryEmergencyAccount(): Promise<void> {
  const email = TEMPORARY_EMERGENCY_ACCOUNT.email.toLowerCase();
  const passwordHash = hashPassword(TEMPORARY_EMERGENCY_ACCOUNT.password);

  let user = await storage.getUserByEmail(email);
  if (!user) {
    user = await storage.createUser({
      email,
      passwordHash,
      name: TEMPORARY_EMERGENCY_ACCOUNT.name,
    });
    await storage.createChildProfile({
      userId: user.id,
      name: "My child",
      avatar: "default-avatar.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
      sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
    });
    console.warn(
      "[TEMPORARY] Created emergency caregiver account for %s. Delete server/temporaryEmergencyAccount.ts when done.",
      email,
    );
    return;
  }

  await storage.updateUser(user.id, { passwordHash });

  const children = await storage.getChildProfilesByUserId(user.id);
  if (children.length === 0) {
    await storage.createChildProfile({
      userId: user.id,
      name: "My child",
      avatar: "default-avatar.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
      sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
    });
  }

  console.warn(
    "[TEMPORARY] Reset password for %s via emergency access. Delete server/temporaryEmergencyAccount.ts when done.",
    email,
  );
}
