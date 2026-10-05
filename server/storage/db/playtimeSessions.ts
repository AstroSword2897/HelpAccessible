import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "../../db";
import { playtimeSessions } from "@shared/schema";
import type { PlaytimeSessionRow } from "@shared/schema";
import type { PlaytimeSessionState, PlaytimeSessionEndReason } from "@shared/learn-and-play/playtimeSession";

function requireDatabase() {
  if (!db) throw new Error("Database is not configured");
  return db;
}

/** The route reads the current row (or defaults), merges in whatever changed, and passes the
 *  full shape back — this layer is dumb persist-only, it does not partially patch. */
export type PlaytimeSessionUpdate = {
  state: PlaytimeSessionState;
  endReason?: PlaytimeSessionEndReason | null;
  startedAt?: Date | null;
  lastHeartbeatAt?: Date | null;
  endedAt?: Date | null;
  /** Written only when provided (session start). Omitted = left unchanged, so an ordinary state
   *  write can never clobber a completion recorded concurrently by markPlaytimeRequiredActivityComplete. */
  requiredSubdomainIds?: string[];
  completedRequiredSubdomainIds?: string[];
};

export async function getPlaytimeSession(childId: number): Promise<PlaytimeSessionRow | null> {
  const database = requireDatabase();
  const [row] = await database
    .select()
    .from(playtimeSessions)
    .where(eq(playtimeSessions.childId, childId));
  return row ?? null;
}

export async function upsertPlaytimeSessionState(
  childId: number,
  update: PlaytimeSessionUpdate,
): Promise<PlaytimeSessionRow> {
  const database = requireDatabase();
  const now = new Date();
  const values = {
    childId,
    state: update.state,
    endReason: update.endReason ?? null,
    startedAt: update.startedAt ?? null,
    lastHeartbeatAt: update.lastHeartbeatAt ?? null,
    endedAt: update.endedAt ?? null,
    requiredSubdomainIds: update.requiredSubdomainIds ?? [],
    completedRequiredSubdomainIds: update.completedRequiredSubdomainIds ?? [],
    updatedAt: now,
  };
  const [row] = await database
    .insert(playtimeSessions)
    .values(values)
    .onConflictDoUpdate({
      target: playtimeSessions.childId,
      set: {
        state: values.state,
        endReason: values.endReason,
        startedAt: values.startedAt,
        lastHeartbeatAt: values.lastHeartbeatAt,
        endedAt: values.endedAt,
        ...(update.requiredSubdomainIds !== undefined ? { requiredSubdomainIds: update.requiredSubdomainIds } : {}),
        ...(update.completedRequiredSubdomainIds !== undefined
          ? { completedRequiredSubdomainIds: update.completedRequiredSubdomainIds }
          : {}),
        updatedAt: now,
      },
    })
    .returning();
  return row;
}

/** What a request read: the session's state and start time, or null when the child had no row yet.
 *  startedAt identifies the session (a restart sets a new one); state identifies its phase. */
export type PlaytimeSessionVersion = { state: PlaytimeSessionState; startedAt: Date | null } | null;

/**
 * Compare-and-set write: persists `update` only if the child's row is still the session and phase
 * the caller read (same state and startedAt, or still absent). Returns null when another request
 * changed it in between, so a stale read can never overwrite a newer session (e.g. a delayed /end
 * ending a session /start just created). A required-activity mark changes neither field, so it
 * never makes this fail.
 */
export async function updatePlaytimeSessionStateIfUnchanged(
  childId: number,
  expected: PlaytimeSessionVersion,
  update: PlaytimeSessionUpdate,
): Promise<PlaytimeSessionRow | null> {
  const database = requireDatabase();
  const now = new Date();
  const set = {
    state: update.state,
    endReason: update.endReason ?? null,
    startedAt: update.startedAt ?? null,
    lastHeartbeatAt: update.lastHeartbeatAt ?? null,
    endedAt: update.endedAt ?? null,
    ...(update.requiredSubdomainIds !== undefined ? { requiredSubdomainIds: update.requiredSubdomainIds } : {}),
    ...(update.completedRequiredSubdomainIds !== undefined
      ? { completedRequiredSubdomainIds: update.completedRequiredSubdomainIds }
      : {}),
    updatedAt: now,
  };
  if (expected === null) {
    const [created] = await database
      .insert(playtimeSessions)
      .values({ childId, requiredSubdomainIds: [], completedRequiredSubdomainIds: [], ...set })
      .onConflictDoNothing({ target: playtimeSessions.childId })
      .returning();
    return created ?? null;
  }
  const [row] = await database
    .update(playtimeSessions)
    .set(set)
    .where(
      and(
        eq(playtimeSessions.childId, childId),
        eq(playtimeSessions.state, expected.state),
        expected.startedAt === null
          ? isNull(playtimeSessions.startedAt)
          : eq(playtimeSessions.startedAt, expected.startedAt),
      ),
    )
    .returning();
  return row ?? null;
}

/**
 * Atomically records that a required activity was completed in the child's live session. One
 * conditional UPDATE, so concurrent trials can't lose each other's completion. No-op (false) when
 * there is no STARTING/ACTIVE session, the subdomain isn't required, or it is already recorded.
 */
export async function markPlaytimeRequiredActivityComplete(childId: number, subdomainId: string): Promise<boolean> {
  const database = requireDatabase();
  const rows = await database
    .update(playtimeSessions)
    .set({
      completedRequiredSubdomainIds: sql`${playtimeSessions.completedRequiredSubdomainIds} || jsonb_build_array(${subdomainId}::text)`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(playtimeSessions.childId, childId),
        inArray(playtimeSessions.state, ["STARTING", "ACTIVE"]),
        sql`${playtimeSessions.requiredSubdomainIds} ? ${subdomainId}`,
        sql`NOT (${playtimeSessions.completedRequiredSubdomainIds} ? ${subdomainId})`,
      ),
    )
    .returning({ id: playtimeSessions.id });
  return rows.length > 0;
}
