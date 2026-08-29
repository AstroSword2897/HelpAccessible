import type { Request, Response } from "express";
import { sessionClaimsSchema } from "@shared/auth-service/schemas";
import { hashSessionToken } from "@shared/auth-service/sessionId";
import { authError } from "../errors";
import { extractSessionToken, requestIdOf } from "../http";
import { SessionStoreUnavailableError, type SessionLookup } from "../session/types";

export function verifySessionHandler(lookup: SessionLookup) {
  return async (req: Request, res: Response): Promise<void> => {
    const requestId = requestIdOf(req);
    const token = extractSessionToken(req);
    if (!token) {
      res.status(401).json(authError("unauthorized", "Not signed in", requestId));
      return;
    }
    try {
      const session = await lookup(token);
      if (!session) {
        res.status(401).json(authError("unauthorized", "Not signed in", requestId));
        return;
      }
      const body = {
        userId: session.userId,
        email: session.email,
        role: session.role,
        sessionId: hashSessionToken(token),
        requestId,
      };
      const parsed = sessionClaimsSchema.safeParse(body);
      if (!parsed.success) {
        res.status(500).json(authError("internal_error", "Internal Server Error", requestId));
        return;
      }
      res.status(200).json(parsed.data);
    } catch (err) {
      if (err instanceof SessionStoreUnavailableError) {
        res.status(500).json(authError("internal_error", "Internal Server Error", requestId));
        return;
      }
      res.status(500).json(authError("internal_error", "Internal Server Error", requestId));
    }
  };
}
