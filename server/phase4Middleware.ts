import type { Request, Response } from "express";
import type { UserRole } from "@shared/schema";
import type { IStorage } from "./storage";
import { logger } from "./log";

export function sessionRole(req: Request): UserRole {
  return req.sessionUser?.role ?? "caregiver";
}

export function requireCaregiver(req: Request, res: Response): boolean {
  if (!req.sessionUser) {
    res.status(401).json({ message: "Authentication required." });
    return false;
  }
  if (sessionRole(req) !== "caregiver") {
    res.status(403).json({
      error: {
        code: "FORBIDDEN",
        message: "This endpoint is restricted to caregiver accounts.",
      },
    });
    return false;
  }
  return true;
}

export function requireTherapist(req: Request, res: Response): boolean {
  if (!req.sessionUser) {
    res.status(401).json({ message: "Authentication required." });
    return false;
  }
  if (sessionRole(req) !== "therapist") {
    res.status(403).json({
      error: {
        code: "FORBIDDEN",
        message: "This endpoint is restricted to therapist accounts.",
      },
    });
    return false;
  }
  return true;
}

/**
 * Grant a therapist read access to a child only through an active, unexpired link.
 * SEC-05: when `req` is given, every grant is audit-logged here (one place for every route), and a failed audit
 * write is reported as an error rather than swallowed. Access is not denied on an audit failure (owner decision,
 * REMAINING_WORK_PLAN P1-26).
 */
export async function assertTherapistAccessToChild(
  therapistId: number,
  childId: number,
  storage: IStorage,
  res: Response,
  req?: Request,
): Promise<boolean> {
  const link = await storage.getTherapistChildLink(therapistId, childId);

  if (!link || link.status !== "active") {
    res.status(403).json({
      error: {
        code: "FORBIDDEN",
        message: "You do not have access to this child profile.",
      },
    });
    return false;
  }

  if (link.expiresAt && new Date(link.expiresAt as Date) < new Date()) {
    await storage.revokeTherapistLink(link.id, therapistId).catch(() => {});
    res.status(403).json({
      error: {
        code: "FORBIDDEN",
        message:
          "Your access to this child profile has expired. Ask the caregiver to re-invite you.",
      },
    });
    return false;
  }

  if (req) await auditTherapistAccess(storage, req, therapistId, childId);
  return true;
}

async function auditTherapistAccess(storage: IStorage, req: Request, therapistId: number, childId: number): Promise<void> {
  try {
    await storage.logTherapistAccess({
      therapistId,
      childId,
      route: req.originalUrl?.split("?")[0] || req.path,
      method: req.method,
      requestId: (req as Request & { auxelRequestId?: string }).auxelRequestId,
    });
  } catch (err) {
    logger.error(
      { event_type: "therapist_access_audit_failed", therapistId, childId, err: err instanceof Error ? err.message : String(err) },
      "[therapist-access] audit row could not be written",
    );
  }
}
