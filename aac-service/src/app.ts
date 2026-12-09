import express, { type Express } from "express";
import { installZod3Messages } from "@shared/zodMessages";
import { requestIdMiddleware } from "./http";
import { boardsHandler } from "./routes/boards";
import { ingestHandler, listHandler } from "./routes/tabletEvents";
import { createMemoryStore, type TabletEventStore } from "./store";
import { requireServiceToken, serviceTokenFromEnv } from "./serviceAuth";

export function createApp(overrides?: { store?: TabletEventStore; serviceToken?: string }): Express {
  installZod3Messages();
  const app = express();
  const store = overrides?.store ?? createMemoryStore();
  app.use(requestIdMiddleware);
  // Matches the monolith's default JSON body limit; the proxy never forwards larger bodies.
  app.use(express.json({ limit: "100kb" }));
  app.get("/health", (_req, res) => res.status(200).json({ status: "ok" }));
  app.get("/ready", (_req, res) => res.status(200).json({ status: "ok" }));
  app.use("/v1", requireServiceToken(overrides && "serviceToken" in overrides ? overrides.serviceToken : serviceTokenFromEnv()));
  app.get("/v1/boards", boardsHandler());
  app.post("/v1/tablet-events", ingestHandler(store));
  app.get("/v1/tablet-events", listHandler(store));
  return app;
}
// Task (PR #308): zod 4 across the app and services, keeping zod 3 error messages.
