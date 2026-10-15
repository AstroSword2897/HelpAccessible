import { DOMAIN_IDS, domainForSubdomain, SUBDOMAIN_IDS, type DomainId, type SubdomainId } from "./taxonomy";
import { LAP_THEME_IDS, type LapThemeId, type LapThemeResolutionSource } from "./themeRegistry";
import { communicationModalitySchema } from "./play-comm/schemas";
import type { CommunicationModality } from "./play-comm/types";
import { CUSTOMIZATION_OPTION_IDS } from "./worldCustomization";

export type SensoryIntensity = "calm" | "standard" | "high";

/**
 * Allowed-list contract (AU-PLAY-02): `null` = all allowed, `[]` = nothing allowed, a non-empty
 * list = only those. Always test membership through isWorldAllowed / isDomainAllowed.
 */
export type AllowedList<T extends string> = T[] | null;

export type PlaytimeSettings = {
  allowedWorldIds: AllowedList<LapThemeId>;
  allowedDomainIds: AllowedList<DomainId>;
  sessionDurationMinutes: number | null;
  sensoryIntensity: SensoryIntensity;
  reducedMotion: boolean;
  soundEnabled: boolean;
  allowedCommunicationModalities: CommunicationModality[];
  requiredSubdomainIds: SubdomainId[];
  /**
   * AU-PLAY-05. Off by default: nothing a child chooses about their world is stored until a
   * caregiver turns this on. See docs/PLAYTIME_KID_PREFERENCE_LEGAL_GATE.md.
   */
  customizationEnabled: boolean;
  allowedCustomizationIds: AllowedList<string>;
};

export const ALL_COMMUNICATION_MODALITIES = communicationModalitySchema.options;

/** AAC must remain available even if a caregiver-supplied list omits it. */
export const AAC_ALWAYS_AVAILABLE_MODALITY: CommunicationModality = "aac_symbol";

export const DEFAULT_PLAYTIME_SETTINGS: PlaytimeSettings = {
  allowedWorldIds: null,
  allowedDomainIds: null,
  sessionDurationMinutes: null,
  sensoryIntensity: "standard",
  reducedMotion: false,
  soundEnabled: true,
  allowedCommunicationModalities: [...ALL_COMMUNICATION_MODALITIES],
  requiredSubdomainIds: [],
  customizationEnabled: false,
  allowedCustomizationIds: null,
};

function isLapThemeId(value: unknown): value is LapThemeId {
  return typeof value === "string" && (LAP_THEME_IDS as readonly string[]).includes(value);
}

function isDomainId(value: unknown): value is DomainId {
  return typeof value === "string" && (DOMAIN_IDS as readonly string[]).includes(value);
}

function isCustomizationOptionId(value: unknown): value is string {
  return typeof value === "string" && CUSTOMIZATION_OPTION_IDS.includes(value);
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

/**
 * Missing or null -> null (all allowed). An array keeps only known ids, so [] stays [] (nothing
 * allowed). Anything else, including a non-empty array of only unknown ids, fails closed to [].
 */
function normalizeAllowedList<T extends string>(raw: unknown, isKnown: (v: unknown) => v is T): AllowedList<T> {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw)) return [];
  return raw.filter(isKnown);
}

export function isWorldAllowed(settings: Pick<PlaytimeSettings, "allowedWorldIds">, worldId: string): boolean {
  if (!isLapThemeId(worldId)) return false;
  return settings.allowedWorldIds === null || settings.allowedWorldIds.includes(worldId);
}

export function isDomainAllowed(settings: Pick<PlaytimeSettings, "allowedDomainIds">, domainId: string): boolean {
  if (!isDomainId(domainId)) return false;
  return settings.allowedDomainIds === null || settings.allowedDomainIds.includes(domainId);
}

/**
 * Never hand gameplay a world the caregiver disallowed. A disallowed pick becomes the first allowed
 * world (LAP_THEME_IDS order, so it is deterministic). With nothing allowed, worldsAvailable is
 * false and the theme is left as-is purely so the shell can still render.
 */
export function restrictThemeToAllowedWorlds(
  resolved: { themeId: LapThemeId; source: LapThemeResolutionSource },
  settings: Pick<PlaytimeSettings, "allowedWorldIds">,
): { themeId: LapThemeId; source: LapThemeResolutionSource; worldsAvailable: boolean } {
  if (isWorldAllowed(settings, resolved.themeId)) return { ...resolved, worldsAvailable: true };
  const firstAllowed = LAP_THEME_IDS.find((id) => isWorldAllowed(settings, id));
  if (!firstAllowed) return { ...resolved, worldsAvailable: false };
  return { themeId: firstAllowed, source: "allowed_worlds", worldsAvailable: true };
}

/**
 * Whether a child may change one cosmetic option. Fails closed twice over: customization must be
 * switched on at all, and the option must be inside the caregiver's allowed list.
 */
export function isCustomizationAllowed(
  settings: Pick<PlaytimeSettings, "customizationEnabled" | "allowedCustomizationIds">,
  optionId: string,
): boolean {
  if (!settings.customizationEnabled) return false;
  if (!isCustomizationOptionId(optionId)) return false;
  return settings.allowedCustomizationIds === null || settings.allowedCustomizationIds.includes(optionId);
}

/** The options a child may actually be offered, in catalog order. */
export function allowedCustomizationOptionIds(
  settings: Pick<PlaytimeSettings, "customizationEnabled" | "allowedCustomizationIds">,
): string[] {
  if (!settings.customizationEnabled) return [];
  return CUSTOMIZATION_OPTION_IDS.filter((id) => isCustomizationAllowed(settings, id));
}

/** Required activities whose activity type (domain) the caregiver doesn't allow; they can never be completed. */
export function requiredOutsideAllowedDomains(
  settings: Pick<PlaytimeSettings, "allowedDomainIds" | "requiredSubdomainIds">,
): SubdomainId[] {
  return settings.requiredSubdomainIds.filter(
    (id) => !(SUBDOMAIN_IDS as readonly string[]).includes(id) || !isDomainAllowed(settings, domainForSubdomain(id)),
  );
}

/**
 * The required activities a session can actually ask for: playable ones only. With no worlds
 * allowed nothing is playable, so nothing is required. This keeps "I'm done" from being blocked
 * forever by a requirement the child cannot reach.
 */
export function playableRequiredSubdomains(settings: PlaytimeSettings): SubdomainId[] {
  if (settings.allowedWorldIds !== null && settings.allowedWorldIds.length === 0) return [];
  const notAllowed = new Set(requiredOutsideAllowedDomains(settings));
  return settings.requiredSubdomainIds.filter((id) => !notAllowed.has(id));
}

/** Untrusted/partial persisted rows -> a fully-populated, valid PlaytimeSettings. */
export function normalizePlaytimeSettings(raw: unknown): PlaytimeSettings {
  const base: PlaytimeSettings = { ...DEFAULT_PLAYTIME_SETTINGS };
  if (raw == null || typeof raw !== "object") return base;
  const o = raw as Record<string, unknown>;

  base.allowedWorldIds = normalizeAllowedList(o.allowedWorldIds, isLapThemeId);
  base.allowedDomainIds = normalizeAllowedList(o.allowedDomainIds, isDomainId);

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

  if (typeof o.customizationEnabled === "boolean") base.customizationEnabled = o.customizationEnabled;
  base.allowedCustomizationIds = normalizeAllowedList(o.allowedCustomizationIds, isCustomizationOptionId);

  if (Array.isArray(o.requiredSubdomainIds)) {
    base.requiredSubdomainIds = o.requiredSubdomainIds.filter(
      (v): v is SubdomainId => typeof v === "string",
    );
  }

  return base;
}
