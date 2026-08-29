import { z } from "zod";

/**
 * Wire schemas for auth-service HTTP (OpenAPI `auth-service/openapi/v1.yaml`).
 * Source of truth for CI JSON Schema snapshots under `contracts/http/auth/`.
 * OpenAPI remains the published API surface; keep these shapes aligned by hand
 * until a codegen gate is approved.
 *
 * SessionClaims does not include display `name`. The monolith enriches
 * `req.sessionUser.name` via `storage.getUserById` after a successful verify.
 */

export const authErrorSchema = z
  .object({
    code: z.string().min(1),
    message: z.string(),
    requestId: z.string().min(1),
  })
  .strict();

export const sessionClaimsSchema = z
  .object({
    userId: z.number().int().min(1),
    email: z.string().email(),
    role: z.enum(["caregiver", "therapist"]),
    sessionId: z.string().min(1),
    requestId: z.string().min(1),
  })
  .strict();

export type AuthError = z.infer<typeof authErrorSchema>;
export type SessionClaims = z.infer<typeof sessionClaimsSchema>;

export const AUTH_ERROR_CODES = [
  "validation_error",
  "unauthorized",
  "forbidden",
  "not_found",
  "rate_limited",
  "internal_error",
] as const;

export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[number];
