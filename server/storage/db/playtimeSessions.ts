import { and, eq, inArray, sql } from "drizzle-orm";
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
