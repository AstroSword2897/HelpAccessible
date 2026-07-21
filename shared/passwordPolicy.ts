import { z } from "zod";

/** Minimum length for caregiver / therapist passwords. */
export const PASSWORD_MIN_LENGTH = 12 as const;
/** Cap input size to limit hashing DoS. */
export const PASSWORD_MAX_LENGTH = 128 as const;

export const PASSWORD_POLICY_HINT =
  `At least ${PASSWORD_MIN_LENGTH} characters, and at least 3 of: lowercase, uppercase, a digit, a special character.`;

function characterClassCount(password: string): number {
  let classes = 0;
  if (/[a-z]/.test(password)) classes++;
  if (/[A-Z]/.test(password)) classes++;
  if (/[0-9]/.test(password)) classes++;
  if (/[^a-zA-Z0-9]/.test(password)) classes++;
  return classes;
}

/** Shared password rules for signup, change, reset, and therapist invite. */
export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH, `Password must be at most ${PASSWORD_MAX_LENGTH} characters`)
  .refine((p) => characterClassCount(p) >= 3, {
    message:
      "Password must include at least 3 of: lowercase letters, uppercase letters, digits, special characters",
  });

export function passwordMeetsPolicy(password: string): boolean {
  return passwordSchema.safeParse(password).success;
}
