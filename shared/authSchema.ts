/**
 * Shadow identity tables in the reserved `auth` PostgreSQL schema.
 * Column factories shared with public tables — see shared/identityTableColumns.ts.
 * RFC: docs/adr/002-auth-schema-dual-write.md
 */
import { index, integer, pgSchema, uniqueIndex } from "drizzle-orm/pg-core";
import {
  buildSessionsColumns,
  buildTherapistChildLinksColumns,
  buildTherapistInvitesColumns,
  buildUsersColumns,
} from "./identityTableColumns";

export const authPgSchema = pgSchema("auth");

export const authUsers = authPgSchema.table(
  "users",
  buildUsersColumns(),
  (t) => ({
    authUsersEmailIdx: index("auth_idx_users_email").on(t.email),
    authUsersRoleIdx: index("auth_idx_users_role").on(t.role),
  }),
);

const sessionBase = buildSessionsColumns();

export const authSessions = authPgSchema.table(
  "sessions",
  {
    id: sessionBase.id,
    userId: integer("user_id")
      .notNull()
      .references(() => authUsers.id),
    token: sessionBase.token,
    expiresAt: sessionBase.expiresAt,
    createdAt: sessionBase.createdAt,
  },
  (t) => ({
    authSessionsTokenUq: uniqueIndex("auth_sessions_token_unique").on(t.token),
    authSessionsTokenIdx: index("auth_idx_sessions_token").on(t.token),
    authSessionsUserIdIdx: index("auth_idx_sessions_user_id").on(t.userId),
    authSessionsExpiresAtIdx: index("auth_idx_sessions_expires_at").on(t.expiresAt),
  }),
);

export const authTherapistInvites = authPgSchema.table("therapist_invites", buildTherapistInvitesColumns());

export const authTherapistChildLinks = authPgSchema.table(
  "therapist_child_links",
  buildTherapistChildLinksColumns(),
);
