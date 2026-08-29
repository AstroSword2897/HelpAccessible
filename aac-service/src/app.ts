import express, { type Express } from "express";
import { requestIdMiddleware } from "./http";
import { boardsHandler } from "./routes/boards";
import { ingestHandler, listHandler } from "./routes/tabletEvents";
import { createMemoryStore, type TabletEventStore } from "./store";

export function createApp(overrides?: { store?: TabletEventStore }): Express {
  const app = express();
  const store = overrides?.store ?? createMemoryStore();
  app.use(requestIdMiddleware);
  app.use(express.json({ limit: "256kb" }));
  app.get("/health", (_req, res) => res.status(200).json({ status: "ok" }));
  app.get("/ready", (_req, res) => res.status(200).json({ status: "ok" }));
  app.get("/v1/boards", boardsHandler());
  app.post("/v1/tablet-events", ingestHandler(store));
  app.get("/v1/tablet-events", listHandler(store));
  return app;
}
