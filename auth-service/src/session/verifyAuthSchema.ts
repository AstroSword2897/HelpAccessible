import { hashToken } from "../security/token";
import { SessionStoreUnavailableError, normalizeRole, type VerifiedSession } from "./types";
import { pool, type Queryable } from "../db";

type SessionRow = {
  user_id: number;
  email: string;
  role: string | null;
  expires_at: Date;
};

export async function verifyAuthSchemaSession(
  db: Queryable | null = pool,
  token: string,
): Promise<VerifiedSession | null> {
  if (!db) {
    throw new SessionStoreUnavailableError("Auth database client is unavailable");
  }
  const hashed = hashToken(token);
  try {
    const result = await db.query<SessionRow>(
      `SELECT u.id AS user_id, u.email, u.role, s.expires_at
       FROM auth.sessions s
       INNER JOIN auth.users u ON s.user_id = u.id
       WHERE s.token = $1`,
      [hashed],
    );
    const row = result.rows[0];
    if (!row) return null;
    if (new Date(row.expires_at) < new Date()) return null;
    return {
      userId: row.user_id,
      email: row.email,
      role: normalizeRole(row.role),
    };
  } catch (err) {
    throw new SessionStoreUnavailableError(
      err instanceof Error ? err.message : "Auth-schema session lookup failed",
    );
  }
}
