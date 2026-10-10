import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { authError } from "./errors";
import { requestIdMiddleware, requestIdOf } from "./http";
import { healthHandler, readyHandler } from "./routes/health";
import { verifySessionHandler } from "./routes/verifySession";
import { createSessionLookup } from "./session/lookup";
import type { SessionLookup } from "./session/types";

/**
 * Last middleware: any error that escapes a route becomes the service's JSON error contract.
 * Never Express's default HTML page, never a stack trace, in any environment (VERIFY-3).
 */
export function jsonErrorHandler(_err: unknown, req: Request, res: Response, next: NextFunction): void {
  if (res.headersSent) {
    next(_err);
    return;
  }
  res.status(500).json(authError("internal_error", "Internal Server Error", requestIdOf(req)));
}

export function createApp(overrides?: { lookup?: SessionLookup }): Express {
  const app = express();
  const lookup = overrides?.lookup ?? createSessionLookup();

  app.use(requestIdMiddleware);
  app.get("/health", healthHandler);
  app.get("/ready", readyHandler);
  app.post("/v1/session/verify", verifySessionHandler(lookup));
  app.use(jsonErrorHandler);

  return app;
}
