import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { installZod3Messages } from "@shared/zodMessages";
import { authError } from "./errors";
import { requestIdMiddleware, requestIdOf } from "./http";
import { healthHandler, readyHandler } from "./routes/health";
import { verifySessionHandler } from "./routes/verifySession";
import { createSessionLookup } from "./session/lookup";
import type { SessionLookup } from "./session/types";
import { requireServiceToken, serviceTokenFromEnv } from "./serviceAuth";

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

export function createApp(overrides?: { lookup?: SessionLookup; serviceToken?: string }): Express {
  installZod3Messages();
  const app = express();
  const lookup = overrides?.lookup ?? createSessionLookup();
  const serviceToken = overrides && "serviceToken" in overrides ? overrides.serviceToken : serviceTokenFromEnv();

  app.use(requestIdMiddleware);
  app.get("/health", healthHandler);
  app.get("/ready", readyHandler);
  // B6: /v1 answers only the main app (AUTH_SERVICE_TOKEN).
  app.use("/v1", requireServiceToken(serviceToken));
  app.post("/v1/session/verify", verifySessionHandler(lookup));
  app.use(jsonErrorHandler);

  return app;
}
