import express, { type Express } from "express";
import { requestIdMiddleware } from "./http";
import { healthHandler, readyHandler } from "./routes/health";
import { verifySessionHandler } from "./routes/verifySession";
import { createSessionLookup } from "./session/lookup";
import type { SessionLookup } from "./session/types";
import { requireServiceToken, serviceTokenFromEnv } from "./serviceAuth";

export function createApp(overrides?: { lookup?: SessionLookup; serviceToken?: string }): Express {
  const app = express();
  const lookup = overrides?.lookup ?? createSessionLookup();
  const serviceToken = overrides && "serviceToken" in overrides ? overrides.serviceToken : serviceTokenFromEnv();

  app.use(requestIdMiddleware);
  app.get("/health", healthHandler);
  app.get("/ready", readyHandler);
  // B6: /v1 answers only the main app (AUTH_SERVICE_TOKEN).
  app.use("/v1", requireServiceToken(serviceToken));
  app.post("/v1/session/verify", verifySessionHandler(lookup));

  return app;
}
