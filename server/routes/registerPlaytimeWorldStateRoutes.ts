import type { Express } from "express";
import { api } from "@shared/routes";
import { resolveLapTheme, LAP_THEME_IDS, type LapThemeId } from "@shared/learn-and-play";
import { computeWorldState } from "@shared/learn-and-play/worldState";
import {
  isWorldAllowed,
  restrictThemeToAllowedWorlds,
  type PlaytimeSettings,
} from "@shared/learn-and-play/playtimeSettings";
import { assertNoBannedPlayCommFields } from "@shared/learn-and-play/play-comm";
import { storage } from "../storage";
import { loadPlaytimeSettings } from "../playtime/loadPlaytimeSettings";
import { assertChildAccess, assertPlaytimeEnabled } from "../security/childAccess";
import { assertChildModeChild } from "../security/childModeGate";
import { requireAuth, resolveRequestedChildId } from "./httpContext";
import { getIaIndependentLevelsForChild } from "./registerLearnAndPlayRoutes";

/** The world the child is actually placed in: the same restricted pick /theme-resolution returns.
 *  null when the caregiver allows no worlds. */
async function resolveActiveThemeId(childId: number, settings: PlaytimeSettings): Promise<LapThemeId | null> {
  const pref = await storage.getLapThemePreference(childId);
  const iaIndependentLevels = getIaIndependentLevelsForChild(childId);
  const restricted = restrictThemeToAllowedWorlds(
    resolveLapTheme({ override: pref?.override ?? "auto", kidPreference: null, iaIndependentLevels }),
    settings,
  );
  return restricted.worldsAvailable ? restricted.themeId : null;
}

/**
 * Derives unlocked/playable locations and reconciles them against (a) the caregiver's
 * `allowedWorldIds` and (b) whichever theme is *actually* currently resolved for gameplay —
 * a location the child is really playing in right now must never be shown locked, even if the
 * world-state unlock threshold hasn't been met yet (e.g. a caregiver override or the
 * ia_affinity precedence tier can hand the child a theme in as few as two trials).
 */
async function computeReconciledWorldState(childId: number) {
  const countsByLocation = await storage.getWorldActivityCountsByLocation(childId);
  const { unlockedLocationIds, unlockedObjectIds } = computeWorldState(countsByLocation);
  const settings = await loadPlaytimeSettings(childId);
  const activeThemeId = await resolveActiveThemeId(childId, settings);

  const unlockedSet = new Set<LapThemeId>(unlockedLocationIds);
  if (activeThemeId) unlockedSet.add(activeThemeId);

  const playableSet = new Set<LapThemeId>(
    LAP_THEME_IDS.filter((id) => unlockedSet.has(id) && isWorldAllowed(settings, id)),
  );
  if (activeThemeId) playableSet.add(activeThemeId);

  const visit = await storage.getPlaytimeWorldVisit(childId);
  const lastVisitedLocationId =
    visit?.lastVisitedLocationId && playableSet.has(visit.lastVisitedLocationId as LapThemeId)
      ? (visit.lastVisitedLocationId as LapThemeId)
      : null;

  const completedActivityCount = LAP_THEME_IDS.reduce(
    (sum, id) => sum + (countsByLocation[id] ?? 0),
    0,
  );

  // A location the client can't tell "not yet earned, but allowed" apart from "disallowed by
  // the caregiver" using only unlocked/playable sets (both would just read "not playable"). The
  // caregiver's full allowedWorldIds is deliberately never sent to the client (settings-leak
  // prevention — see childModeGate), but this coarse per-location tri-state is safe to expose:
  // it reveals no more than "is this place open to me," which playableLocationIds already does.
  const locationStates: Record<LapThemeId, "playable" | "locked-with-progress" | "unavailable"> =
    {} as Record<LapThemeId, "playable" | "locked-with-progress" | "unavailable">;
  for (const id of LAP_THEME_IDS) {
    locationStates[id] = playableSet.has(id)
      ? "playable"
      : isWorldAllowed(settings, id)
        ? "locked-with-progress"
        : "unavailable";
  }

  return {
    completedActivityCount,
    countsByLocation,
    unlockedLocationIds: Array.from(unlockedSet),
    unlockedObjectIds,
    playableLocationIds: Array.from(playableSet),
    locationStates,
    lastVisitedLocationId,
    sensoryControls: {
      sensoryIntensity: settings.sensoryIntensity,
      reducedMotion: settings.reducedMotion,
      soundEnabled: settings.soundEnabled,
    },
  };
}

export function registerPlaytimeWorldStateRoutes(app: Express): void {
  app.get(api.learnAndPlayWorldState.get.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = api.learnAndPlayWorldState.get.query.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid childId" });
    }
    let childId: number;
    try {
      childId = await resolveRequestedChildId(req, parsed.data.childId ?? null);
    } catch {
      return res.status(404).json({ message: "Profile not found" });
    }
    if (!assertChildModeChild(req, res, childId)) return;
    const childProfile = await storage.getChildProfile(childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (!(await assertChildAccess(req, res, storage, childProfile.userId, childId, "read"))) return;
    if (!assertPlaytimeEnabled(childProfile, res)) return;

    const body = await computeReconciledWorldState(childId);
    assertNoBannedPlayCommFields(body, "world-state response");
    res.json(body);
  });

  app.post(api.learnAndPlayWorldState.visit.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = api.learnAndPlayWorldState.visit.input.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid body" });
    }
    if (!assertChildModeChild(req, res, parsed.data.childId)) return;
    const childProfile = await storage.getChildProfile(parsed.data.childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (!(await assertChildAccess(req, res, storage, childProfile.userId, parsed.data.childId, "write"))) return;
    if (!assertPlaytimeEnabled(childProfile, res)) return;

    if (parsed.data.locationId !== null) {
      const current = await computeReconciledWorldState(parsed.data.childId);
      if (!current.playableLocationIds.includes(parsed.data.locationId)) {
        return res.status(403).json({ message: "That location is not currently playable." });
      }
    }
    await storage.setPlaytimeWorldVisit(parsed.data.childId, parsed.data.locationId);

    const body = await computeReconciledWorldState(parsed.data.childId);
    assertNoBannedPlayCommFields(body, "world-state response");
    res.json(body);
  });
}
