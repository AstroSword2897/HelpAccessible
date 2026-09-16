import { eq } from "drizzle-orm";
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
        updatedAt: now,
      },
    })
    .returning();
  return row;
}
