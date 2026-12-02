/**
 * Canonical column factories for identity tables mirrored in public + auth.
 * Both schemas MUST call these factories so CI drift checks stay meaningful.
 */
import { integer, serial, text, timestamp } from "drizzle-orm/pg-core";

type IdentityUserRole = "caregiver" | "therapist";

export function buildUsersColumns() {
  return {
    id: serial("id").primaryKey(),
    email: text("email").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    name: text("name").notNull().default("Caregiver"),
    role: text("role").$type<IdentityUserRole>().notNull().default("caregiver"),
    displayTitle: text("display_title"),
    organization: text("organization"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow(),
  };
}

/** Session columns without FK — callers attach references per schema. */
export function buildSessionsColumns() {
  return {
    id: serial("id").primaryKey(),
    userId: integer("user_id").notNull(),
    token: text("token").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow(),
  };
}

export function buildTherapistInvitesColumns() {
  return {
    id: serial("id").primaryKey(),
    token: text("token").notNull().unique(),
    tokenHash: text("token_hash").notNull().unique(),
    caregiverId: integer("caregiver_id").notNull(),
    childId: integer("child_id").notNull(),
    inviteeEmail: text("invitee_email").notNull(),
    therapistId: integer("therapist_id"),
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true, mode: "date" }),
    revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "date" }),
    revokedBy: integer("revoked_by"),
  };
}

export function buildTherapistChildLinksColumns() {
  return {
    id: serial("id").primaryKey(),
    therapistId: integer("therapist_id").notNull(),
    childId: integer("child_id").notNull(),
    caregiverId: integer("caregiver_id").notNull(),
    inviteId: integer("invite_id").notNull(),
    status: text("status").notNull().default("active"),
    grantedAt: timestamp("granted_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "date" }),
    revokedBy: integer("revoked_by"),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }),
  };
}
