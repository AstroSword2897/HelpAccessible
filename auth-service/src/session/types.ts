export type VerifiedSession = {
  userId: number;
  email: string;
  role: "caregiver" | "therapist";
};

export type SessionLookup = (token: string) => Promise<VerifiedSession | null>;

export class SessionStoreUnavailableError extends Error {
  readonly kind = "store_unavailable" as const;
  constructor(message: string) {
    super(message);
    this.name = "SessionStoreUnavailableError";
  }
}

export function normalizeRole(role: string | undefined | null): "caregiver" | "therapist" {
  return role === "therapist" ? "therapist" : "caregiver";
}
