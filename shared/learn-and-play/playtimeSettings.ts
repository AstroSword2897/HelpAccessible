import { DOMAIN_IDS, type DomainId, type SubdomainId } from "./taxonomy";
import { LAP_THEME_IDS, type LapThemeId } from "./themeRegistry";
import { communicationModalitySchema } from "./play-comm/schemas";
import type { CommunicationModality } from "./play-comm/types";

export type SensoryIntensity = "calm" | "standard" | "high";

export type PlaytimeSettings = {
  allowedWorldIds: LapThemeId[];
  allowedDomainIds: DomainId[];
  sessionDurationMinutes: number | null;
  sensoryIntensity: SensoryIntensity;
  reducedMotion: boolean;
  soundEnabled: boolean;
  allowedCommunicationModalities: CommunicationModality[];
  requiredSubdomainIds: SubdomainId[];
};

export const ALL_COMMUNICATION_MODALITIES = communicationModalitySchema.options;

/** AAC must remain available even if a caregiver-supplied list omits it. */
export const AAC_ALWAYS_AVAILABLE_MODALITY: CommunicationModality = "aac_symbol";

export const DEFAULT_PLAYTIME_SETTINGS: PlaytimeSettings = {
  allowedWorldIds: [...LAP_THEME_IDS],
  allowedDomainIds: [...DOMAIN_IDS],
  sessionDurationMinutes: null,
  sensoryIntensity: "standard",
  reducedMotion: false,
  soundEnabled: true,
  allowedCommunicationModalities: [...ALL_COMMUNICATION_MODALITIES],
  requiredSubdomainIds: [],
};

function isLapThemeId(value: unknown): value is LapThemeId {
  return typeof value === "string" && (LAP_THEME_IDS as readonly string[]).includes(value);
}

function isDomainId(value: unknown): value is DomainId {
  return typeof value === "string" && (DOMAIN_IDS as readonly string[]).includes(value);
}

function isCommunicationModality(value: unknown): value is CommunicationModality {
  return (
    typeof value === "string" &&
    (ALL_COMMUNICATION_MODALITIES as readonly string[]).includes(value)
  );
}

/** Ensures aac_symbol is always present, regardless of what was persisted. */
function normalizeModalities(raw: unknown): CommunicationModality[] {
  const filtered = Array.isArray(raw) ? raw.filter(isCommunicationModality) : [];
  const withAac = filtered.includes(AAC_ALWAYS_AVAILABLE_MODALITY)
    ? filtered
    : [...filtered, AAC_ALWAYS_AVAILABLE_MODALITY];
  return withAac.length > 0 ? withAac : [...ALL_COMMUNICATION_MODALITIES];
}

/** Untrusted/partial persisted rows -> a fully-populated, valid PlaytimeSettings. */
export function normalizePlaytimeSettings(raw: unknown): PlaytimeSettings {
  const base: PlaytimeSettings = { ...DEFAULT_PLAYTIME_SETTINGS };
  if (raw == null || typeof raw !== "object") return base;
  const o = raw as Record<string, unknown>;

  if (Array.isArray(o.allowedWorldIds)) {
    const worlds = o.allowedWorldIds.filter(isLapThemeId);
    base.allowedWorldIds = worlds.length > 0 ? worlds : [...LAP_THEME_IDS];
  }

  if (Array.isArray(o.allowedDomainIds)) {
    const domains = o.allowedDomainIds.filter(isDomainId);
    base.allowedDomainIds = domains.length > 0 ? domains : [...DOMAIN_IDS];
  }

  if (typeof o.sessionDurationMinutes === "number" && Number.isFinite(o.sessionDurationMinutes)) {
    base.sessionDurationMinutes = Math.max(1, Math.round(o.sessionDurationMinutes));
  } else {
    base.sessionDurationMinutes = null;
  }

  if (o.sensoryIntensity === "calm" || o.sensoryIntensity === "standard" || o.sensoryIntensity === "high") {
    base.sensoryIntensity = o.sensoryIntensity;
  }

  if (typeof o.reducedMotion === "boolean") base.reducedMotion = o.reducedMotion;
  if (typeof o.soundEnabled === "boolean") base.soundEnabled = o.soundEnabled;

  base.allowedCommunicationModalities = normalizeModalities(o.allowedCommunicationModalities);

  if (Array.isArray(o.requiredSubdomainIds)) {
    base.requiredSubdomainIds = o.requiredSubdomainIds.filter(
      (v): v is SubdomainId => typeof v === "string",
    );
  }

  return base;
}
