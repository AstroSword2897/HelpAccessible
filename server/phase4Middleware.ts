import type { Request, Response } from "express";
import type { UserRole } from "@shared/schema";
import type { IStorage } from "./storage";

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

export async function assertTherapistAccessToChild(
  therapistId: number,
  childId: number,
  storage: IStorage,
  res: Response,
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

  return true;
}
