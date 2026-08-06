import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { sql } from "drizzle-orm";
import * as voiceSchema from "@shared/voiceSchema";

const { Pool } = pg;

/**
 * Connects with auxel_voice_service (migration 041), a member of the
 * NOLOGIN auxel_voice role that owns the voice schema exclusively (migration
 * 035/040). This pool has no access to public tables.
 */
export const isVoiceDatabaseConfigured = Boolean(process.env.VOICE_API_DATABASE_URL);

export const voicePool = isVoiceDatabaseConfigured
  ? new Pool({
      connectionString: process.env.VOICE_API_DATABASE_URL,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    })
  : null;

export const voiceDb = voicePool ? drizzle(voicePool, { schema: voiceSchema }) : null;

export class VoiceDatabaseUnavailableError extends Error {
  constructor() {
    super("VOICE_API_DATABASE_URL is not configured");
  }
}

/** Run at startup to verify the voice-schema database is reachable. */
export async function checkVoiceDatabase(): Promise<boolean> {
  if (!voiceDb) return false;
  try {
    await voiceDb.execute(sql`SELECT 1`);
    return true;
  } catch {
    return false;
  }
}
