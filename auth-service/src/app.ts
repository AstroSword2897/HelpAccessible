import express, { type Express } from "express";
import { requestIdMiddleware } from "./http";
import { healthHandler, readyHandler } from "./routes/health";
import { verifySessionHandler } from "./routes/verifySession";
import { createSessionLookup } from "./session/lookup";
import type { SessionLookup } from "./session/types";

export function createApp(overrides?: { lookup?: SessionLookup }): Express {
  const app = express();
  const lookup = overrides?.lookup ?? createSessionLookup();

  app.use(requestIdMiddleware);
  app.get("/health", healthHandler);
  app.get("/ready", readyHandler);
  app.post("/v1/session/verify", verifySessionHandler(lookup));

  return app;
}
