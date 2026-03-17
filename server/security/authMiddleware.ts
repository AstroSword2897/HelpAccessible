/**
 * Authentication middleware.
 * Reads the raw session token from the cookie, hashes it,
 * and looks up the hashed value in the database.
 */
import type { Request, Response, NextFunction } from "express";

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.sessionUser) {
    return res.status(401).json({ message: "Authentication required." });
  }
  next();
}

/**
 * Ensure the authenticated user owns the given child profile.
 * Call after resolving childId, passing the child's userId.
 */
export function assertOwnsChild(
  sessionUserId: number,
  childUserId: number | null | undefined,
  res: Response
): boolean {
  if (childUserId == null || childUserId !== sessionUserId) {
    res.status(403).json({ message: "Access denied: you do not own this child profile." });
    return false;
  }
  return true;
}
