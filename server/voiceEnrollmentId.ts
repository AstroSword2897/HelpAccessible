/**
 * Format of a voice enrollment id: the voice service's sha256 hex digest (64 lowercase hex).
 * Server-only (VERIFY-2): the id never reaches or comes from a client, so this check lives on the
 * server and in the voice service, not in shared code.
 */
export const VOICE_ENROLLMENT_ID_PATTERN = /^[0-9a-f]{64}$/;

export function isVoiceEnrollmentId(value: unknown): value is string {
  return typeof value === "string" && VOICE_ENROLLMENT_ID_PATTERN.test(value);
}

export class InvalidVoiceEnrollmentIdError extends Error {
  constructor() {
    super("Invalid voice enrollment id");
    this.name = "InvalidVoiceEnrollmentIdError";
  }
}
