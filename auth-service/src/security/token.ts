import { createHash } from "node:crypto";

/** SHA-256 hex of the raw session cookie — matches monolith `server/security/token.ts`. */
export function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}
