import type { Express, Response } from "express";
import { z } from "zod";
import { api } from "@shared/routes";
import { storage } from "../storage";
import { loadPlaytimeSettings } from "../playtime/loadPlaytimeSettings";
import { playableRequiredSubdomains } from "@shared/learn-and-play/playtimeSettings";
import { assertChildAccess } from "../security/childAccess";
import { assertChildModeChild } from "../security/childModeGate";
import { isLearnAndPlayEnabled } from "../learnAndPlayEnabled";
import {
  applyPlaytimeSessionEvent,
  PLAYTIME_HEARTBEAT_TIMEOUT_MS,
  type PlaytimeSessionEndReason,
  type PlaytimeSessionState,
} from "@shared/learn-and-play/playtimeSession";
import type { PlaytimeSessionRow } from "@shared/schema";
import { requireAuth } from "./httpContext";

type SessionSnapshot = {
  state: PlaytimeSessionState;
  endReason: PlaytimeSessionEndReason | null;
  startedAt: Date | null;
  lastHeartbeatAt: Date | null;
  endedAt: Date | null;
  /** Read-only here: written at session start (snapshot) and by the atomic trial mark only. */
  requiredSubdomainIds: string[];
  completedRequiredSubdomainIds: string[];
};

function toSnapshot(row: PlaytimeSessionRow | null): SessionSnapshot {
  if (!row) {
    return {
      state: "LOCKED",
      endReason: null,
      startedAt: null,
      lastHeartbeatAt: null,
      endedAt: null,
      requiredSubdomainIds: [],
      completedRequiredSubdomainIds: [],
    };
  }
  return {
    state: row.state as PlaytimeSessionState,
    endReason: (row.endReason as PlaytimeSessionEndReason | null) ?? null,
    startedAt: row.startedAt,
    lastHeartbeatAt: row.lastHeartbeatAt,
    endedAt: row.endedAt,
    requiredSubdomainIds: row.requiredSubdomainIds ?? [],
    completedRequiredSubdomainIds: row.completedRequiredSubdomainIds ?? [],
  };
}

/**
 * Still-pending requirements from the session's snapshot, judged against the caregiver's CURRENT
 * settings: a requirement that has since become unplayable (domain or all worlds disallowed
 * mid-session) no longer counts, so it can never block "I'm done".
 */
function requiredPending(snapshot: SessionSnapshot, playableNow: readonly string[]): string[] {
  return snapshot.requiredSubdomainIds.filter(
    (id) => !snapshot.completedRequiredSubdomainIds.includes(id) && playableNow.includes(id),
  );
}

async function playableRequiredNow(childId: number, snapshot: SessionSnapshot): Promise<string[]> {
  if (snapshot.requiredSubdomainIds.length === 0) return [];
  // A finished session is a record: its requirements were narrowed to what was playable when it
  // ended (see the end handler), so later settings changes must not alter its outcome.
  if (snapshot.state !== "STARTING" && snapshot.state !== "ACTIVE") return snapshot.requiredSubdomainIds;
  const settings = await loadPlaytimeSettings(childId);
  // The snapshot (not today's list) decides WHAT is required; current settings only decide
  // whether each snapshotted requirement is still playable.
  return playableRequiredSubdomains({ ...settings, requiredSubdomainIds: snapshot.requiredSubdomainIds as typeof settings.requiredSubdomainIds });
}

/** Caregiver-configured cap (AU-PLAY-02) on top of the heartbeat check below — a session that's
 *  still actively heartbeating can still be ended once its total elapsed time exceeds this. */
async function getSessionDurationMinutes(childId: number): Promise<number | null> {
  return (await loadPlaytimeSettings(childId)).sessionDurationMinutes;
}

/** Pure projection, does not persist. STARTING/ACTIVE with a stale (or absent) heartbeat
 *  baseline beyond the timeout window is reported as timed out; STARTING/ACTIVE whose total
 *  elapsed time exceeds the caregiver's configured sessionDurationMinutes ends predictably. */
function withLazyTimeout(
  snapshot: SessionSnapshot,
  now: Date,
  sessionDurationMinutes: number | null,
): SessionSnapshot {
  if (snapshot.state !== "STARTING" && snapshot.state !== "ACTIVE") return snapshot;

  if (sessionDurationMinutes != null && snapshot.startedAt) {
    const elapsedMs = now.getTime() - snapshot.startedAt.getTime();
    if (elapsedMs >= sessionDurationMinutes * 60_000) {
      const durationResult = applyPlaytimeSessionEvent(snapshot.state, "predictable_ending");
      if (durationResult.ok) {
        return { ...snapshot, state: durationResult.to, endReason: "predictable_ending", endedAt: now };
      }
    }
  }

  const baseline = snapshot.lastHeartbeatAt ?? snapshot.startedAt;
  if (!baseline || now.getTime() - baseline.getTime() < PLAYTIME_HEARTBEAT_TIMEOUT_MS) return snapshot;
  const result = applyPlaytimeSessionEvent(snapshot.state, "timeout");
  if (!result.ok) return snapshot;
  return { ...snapshot, state: result.to, endReason: "timeout", endedAt: now };
}

async function serializeFor(childId: number, snapshot: SessionSnapshot) {
  return serialize(snapshot, requiredPending(snapshot, await playableRequiredNow(childId, snapshot)));
}

function serialize(snapshot: SessionSnapshot, pending: string[]) {
  return {
    state: snapshot.state,
    endReason: snapshot.endReason,
    startedAt: snapshot.startedAt?.toISOString() ?? null,
    lastHeartbeatAt: snapshot.lastHeartbeatAt?.toISOString() ?? null,
    endedAt: snapshot.endedAt?.toISOString() ?? null,
    requiredPending: pending,
    requiredIncomplete: snapshot.endedAt !== null && pending.length > 0,
  };
}

/** Persists state only. The required-activity lists are deliberately not written here, so a state
 *  write built from a stale read can't erase a completion a concurrent trial just recorded. */
async function persist(childId: number, snapshot: SessionSnapshot): Promise<PlaytimeSessionRow> {
  const { requiredSubdomainIds: _required, completedRequiredSubdomainIds: _completed, ...state } = snapshot;
  return storage.upsertPlaytimeSessionState(childId, state);
}

/** False (and responds 403) if Playtime is disabled for this child. Also force-locks any
 *  persisted session so a stale STARTING/ACTIVE row doesn't linger once the flag flips off —
 *  distinct from (and layered on top of) the simple shared `assertPlaytimeEnabled` check used
 *  at the other 4 call sites, which have no session row to force-lock. */
async function enforcePlaytimeFlag(
  childId: number,
  profile: { playtimeEnabled: boolean },
  res: Response,
): Promise<boolean> {
  if (profile.playtimeEnabled) return true;
  const existing = toSnapshot(await storage.getPlaytimeSession(childId));
  if (existing.state !== "LOCKED") {
    const result = applyPlaytimeSessionEvent(existing.state, "flag_disabled");
    if (result.ok) {
      await persist(childId, { ...existing, state: result.to, endReason: "flag_disabled", endedAt: new Date() });
    }
  }
  res.status(403).json({
    error: { code: "PLAYTIME_DISABLED", message: "Playtime is disabled for this child." },
  });
  return false;
}

function zodError(res: Response, err: z.ZodError): void {
  res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
}

export function registerPlaytimeSessionRoutes(app: Express): void {
  // ENABLE_LEARN_AND_PLAY is the global kill switch (AU-PLAY-01); same shape as
  // registerLearnAndPlayRoutes / registerPlayCommRoutes.
  if (!isLearnAndPlayEnabled()) {
    app.use("/api/playtime/session", (_req, res) => {
      res.status(404).json({
        error: { code: "FEATURE_DISABLED", message: "Playtime is not enabled" },
      });
    });
    return;
  }

  app.post(api.playtimeSession.start.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const input = api.playtimeSession.start.input.parse(req.body);
      if (!assertChildModeChild(req, res, input.childId)) return;
      const profile = await storage.getChildProfile(input.childId);
      if (!profile) return res.status(404).json({ message: "Profile not found" });
      if (!(await assertChildAccess(req, res, storage, profile.userId, input.childId, "write"))) return;
      if (!(await enforcePlaytimeFlag(input.childId, profile, res))) return;

      const now = new Date();
      const sessionDurationMinutes = await getSessionDurationMinutes(input.childId);
      let snapshot = withLazyTimeout(
        toSnapshot(await storage.getPlaytimeSession(input.childId)),
        now,
        sessionDurationMinutes,
      );

      // Housekeeping chain: ENDING (a session the timeout or time cap ended lazily; a heartbeat
      // may have persisted it) must finalize to COMPLETED, COMPLETED must close to LOCKED, and
      // LOCKED must recheck to AVAILABLE, before "start" is valid — each step is itself a
      // legitimate, table-validated transition; this just chains them in response to one client action.
      if (snapshot.state === "ENDING") {
        const finalizeResult = applyPlaytimeSessionEvent(snapshot.state, "finalize");
        if (finalizeResult.ok) snapshot = { ...snapshot, state: finalizeResult.to };
      }
      if (snapshot.state === "COMPLETED") {
        const closeResult = applyPlaytimeSessionEvent(snapshot.state, "close");
        if (closeResult.ok) snapshot = { ...snapshot, state: closeResult.to };
      }
      if (snapshot.state === "LOCKED") {
        const recheck = applyPlaytimeSessionEvent(snapshot.state, "recheck_availability");
        if (recheck.ok) snapshot = { ...snapshot, state: recheck.to };
      }

      const startResult = applyPlaytimeSessionEvent(snapshot.state, "start");
      if (!startResult.ok) {
        const row = await persist(input.childId, snapshot);
        return res.status(409).json(await serializeFor(row.childId, toSnapshot(row)));
      }
      // Snapshot the caregiver's required activities for this session; later settings changes
      // apply to the next session, not this one.
      const row = await storage.upsertPlaytimeSessionState(input.childId, {
        state: startResult.to,
        endReason: null,
        startedAt: now,
        lastHeartbeatAt: now,
        endedAt: null,
        requiredSubdomainIds: playableRequiredSubdomains(await loadPlaytimeSettings(input.childId)),
        completedRequiredSubdomainIds: [],
      });
      res.json(await serializeFor(row.childId, toSnapshot(row)));
    } catch (err) {
      if (err instanceof z.ZodError) return zodError(res, err);
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post(api.playtimeSession.activate.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const input = api.playtimeSession.activate.input.parse(req.body);
      if (!assertChildModeChild(req, res, input.childId)) return;
      const profile = await storage.getChildProfile(input.childId);
      if (!profile) return res.status(404).json({ message: "Profile not found" });
      if (!(await assertChildAccess(req, res, storage, profile.userId, input.childId, "write"))) return;
      if (!(await enforcePlaytimeFlag(input.childId, profile, res))) return;

      const now = new Date();
      const sessionDurationMinutes = await getSessionDurationMinutes(input.childId);
      const snapshot = withLazyTimeout(
        toSnapshot(await storage.getPlaytimeSession(input.childId)),
        now,
        sessionDurationMinutes,
      );
      const result = applyPlaytimeSessionEvent(snapshot.state, "activate");
      if (!result.ok) {
        const row = await persist(input.childId, snapshot);
        return res.status(409).json(await serializeFor(row.childId, toSnapshot(row)));
      }
      const next: SessionSnapshot = { ...snapshot, state: result.to, lastHeartbeatAt: now };
      const row = await persist(input.childId, next);
      res.json(await serializeFor(row.childId, toSnapshot(row)));
    } catch (err) {
      if (err instanceof z.ZodError) return zodError(res, err);
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post(api.playtimeSession.heartbeat.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const input = api.playtimeSession.heartbeat.input.parse(req.body);
      if (!assertChildModeChild(req, res, input.childId)) return;
      const profile = await storage.getChildProfile(input.childId);
      if (!profile) return res.status(404).json({ message: "Profile not found" });
      if (!(await assertChildAccess(req, res, storage, profile.userId, input.childId, "write"))) return;
      if (!(await enforcePlaytimeFlag(input.childId, profile, res))) return;

      const now = new Date();
      const sessionDurationMinutes = await getSessionDurationMinutes(input.childId);
      const snapshot = withLazyTimeout(
        toSnapshot(await storage.getPlaytimeSession(input.childId)),
        now,
        sessionDurationMinutes,
      );
      if (snapshot.state !== "STARTING" && snapshot.state !== "ACTIVE") {
        const row = await persist(input.childId, snapshot);
        return res.status(409).json(await serializeFor(row.childId, toSnapshot(row)));
      }
      const next: SessionSnapshot = { ...snapshot, lastHeartbeatAt: now };
      const row = await persist(input.childId, next);
      res.json(await serializeFor(row.childId, toSnapshot(row)));
    } catch (err) {
      if (err instanceof z.ZodError) return zodError(res, err);
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post(api.playtimeSession.end.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const input = api.playtimeSession.end.input.parse(req.body);
      if (!assertChildModeChild(req, res, input.childId)) return;
      const profile = await storage.getChildProfile(input.childId);
      if (!profile) return res.status(404).json({ message: "Profile not found" });
      if (!(await assertChildAccess(req, res, storage, profile.userId, input.childId, "write"))) return;
      if (!(await enforcePlaytimeFlag(input.childId, profile, res))) return;

      const now = new Date();
      const sessionDurationMinutes = await getSessionDurationMinutes(input.childId);
      const snapshot = withLazyTimeout(
        toSnapshot(await storage.getPlaytimeSession(input.childId)),
        now,
        sessionDurationMinutes,
      );
      // Already ended by the timeout or time cap (lazily, possibly persisted as ENDING): finish it
      // with its recorded reason. The session is over either way, so this is not a 409.
      if (snapshot.state === "ENDING") {
        const finalizeResult = applyPlaytimeSessionEvent(snapshot.state, "finalize");
        const row = await persist(
          input.childId,
          finalizeResult.ok ? { ...snapshot, state: finalizeResult.to } : snapshot,
        );
        return res.json(await serializeFor(row.childId, toSnapshot(row)));
      }
      // "I'm done" waits for required activities; the time limit and abandonment never do, so a
      // child is never kept in a session (they end as requiredIncomplete instead).
      const pending = requiredPending(snapshot, await playableRequiredNow(input.childId, snapshot));
      if (
        input.reason === "completion" &&
        pending.length > 0 &&
        (snapshot.state === "STARTING" || snapshot.state === "ACTIVE")
      ) {
        return res.status(409).json({
          error: {
            code: "REQUIRED_ACTIVITIES_PENDING",
            message: "Required activities are not finished yet.",
            pending,
          },
        });
      }
      const endResult = applyPlaytimeSessionEvent(snapshot.state, input.reason);
      if (!endResult.ok) {
        const row = await persist(input.childId, snapshot);
        return res.status(409).json(await serializeFor(row.childId, toSnapshot(row)));
      }
      // ENDING is a transient bookkeeping state with no separate client-facing trigger —
      // auto-finalize to COMPLETED in the same call.
      const finalizeResult = applyPlaytimeSessionEvent(endResult.to, "finalize");
      const finalState = finalizeResult.ok ? finalizeResult.to : endResult.to;
      // Freeze the outcome: keep only requirements still playable at the moment it ended. (The
      // completed list is not rewritten, so a concurrent completion can't be lost.)
      const playableAtEnd = await playableRequiredNow(input.childId, snapshot);
      const row = await storage.upsertPlaytimeSessionState(input.childId, {
        state: finalState,
        endReason: input.reason,
        startedAt: snapshot.startedAt,
        lastHeartbeatAt: snapshot.lastHeartbeatAt,
        endedAt: now,
        requiredSubdomainIds: snapshot.requiredSubdomainIds.filter((id) => playableAtEnd.includes(id)),
      });
      res.json(await serializeFor(row.childId, toSnapshot(row)));
    } catch (err) {
      if (err instanceof z.ZodError) return zodError(res, err);
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.playtimeSession.status.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = api.playtimeSession.status.query.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
    }
    if (!assertChildModeChild(req, res, parsed.data.childId)) return;
    const profile = await storage.getChildProfile(parsed.data.childId);
    if (!profile) return res.status(404).json({ message: "Profile not found" });
    if (!(await assertChildAccess(req, res, storage, profile.userId, parsed.data.childId, "read"))) return;
    if (!profile.playtimeEnabled) {
      // Read-only: report the gate without persisting a mutation on a GET.
      return res.status(403).json({
        error: { code: "PLAYTIME_DISABLED", message: "Playtime is disabled for this child." },
      });
    }
    const now = new Date();
    const sessionDurationMinutes = await getSessionDurationMinutes(parsed.data.childId);
    const snapshot = withLazyTimeout(
      toSnapshot(await storage.getPlaytimeSession(parsed.data.childId)),
      now,
      sessionDurationMinutes,
    );
    res.json(await serializeFor(parsed.data.childId, snapshot));
  });
}
