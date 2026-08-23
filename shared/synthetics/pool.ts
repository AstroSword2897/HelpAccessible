import type { SyntheticPersona } from "./scenario";

export type SyntheticPoolSlot = {
  publicId: string;
  persona: SyntheticPersona;
};

/** 12 leased accounts: 4 per persona. Health monitoring does not need hundreds. */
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
];
