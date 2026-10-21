import type { SyntheticPoolPersona } from "./scenario";

export type SyntheticPoolSlot = {
  publicId: string;
  persona: SyntheticPoolPersona;
};

/** 13 leased accounts: 4 per caregiver persona and one therapist. Health monitoring does not need hundreds. */
export const SYNTHETIC_POOL: SyntheticPoolSlot[] = [
  { publicId: "SU-001", persona: "new_caregiver" },
  { publicId: "SU-002", persona: "returning" },
  { publicId: "SU-003", persona: "power_user" },
  { publicId: "SU-004", persona: "new_caregiver" },
  { publicId: "SU-005", persona: "returning" },
  { publicId: "SU-006", persona: "power_user" },
  { publicId: "SU-007", persona: "new_caregiver" },
  { publicId: "SU-008", persona: "returning" },
  { publicId: "SU-009", persona: "power_user" },
  { publicId: "SU-010", persona: "new_caregiver" },
  { publicId: "SU-011", persona: "returning" },
  { publicId: "SU-012", persona: "power_user" },
  { publicId: "SU-013", persona: "therapist" },
];

/** 1.3a: the therapist persona is linked (read-only) to this pool caregiver's child. */
export const SYNTHETIC_THERAPIST_LINK = { therapist: "SU-013", caregiver: "SU-002" } as const;

/** 1.3d: disposable accounts take the first free id in this range and are deleted by their journey. */
export const DISPOSABLE_PUBLIC_ID_MIN = 900;
export const DISPOSABLE_PUBLIC_ID_MAX = 999;

export function disposablePublicId(n: number): string {
  return `SU-${String(n).padStart(3, "0")}`;
}

export function isDisposablePublicId(publicId: string): boolean {
  const m = /^SU-(\d{3})$/.exec(publicId);
  const n = m ? Number(m[1]) : NaN;
  return n >= DISPOSABLE_PUBLIC_ID_MIN && n <= DISPOSABLE_PUBLIC_ID_MAX;
}
