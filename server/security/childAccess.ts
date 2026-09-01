import type { Request, Response } from "express";
import type { UserRole } from "@shared/schema";
import type { IStorage } from "../storage";
import { assertOwnsChild } from "./authMiddleware";
import { assertTherapistAccessToChild } from "../phase4Middleware";

export type ChildAccessMode = "read" | "write";

/**
 * Caregiver owner OR active therapist link (read). Write remains caregiver-only.
 */
export async function assertChildAccess(
  req: Request,
  res: Response,
  storage: IStorage,
  childUserId: number | null | undefined,
  childId: number,
  mode: ChildAccessMode,
): Promise<boolean> {
  const user = req.sessionUser;
  if (!user) {
    res.status(401).json({ message: "Authentication required." });
    return false;
  }
  const role: UserRole = user.role ?? "caregiver";

  if (role === "caregiver") {
    return assertOwnsChild(user.id, childUserId, res);
  }

  if (role === "therapist") {
    if (mode === "write") {
      res.status(403).json({
        error: { code: "FORBIDDEN", message: "Therapists have read-only access to this resource." },
      });
      return false;
    }
    const ok = await assertTherapistAccessToChild(user.id, childId, storage, res);
    if (ok) {
      await storage.logTherapistAccess({
        therapistId: user.id,
        childId,
        route: req.path,
        method: req.method,
        requestId: (req as Request & { auxelRequestId?: string }).auxelRequestId,
      }).catch(() => {});
    }
    return ok;
  }

  res.status(403).json({ message: "Access denied." });
  return false;
}
