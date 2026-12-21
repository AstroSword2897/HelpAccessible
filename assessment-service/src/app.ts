import express, { type Express } from "express";
import { installZod3Messages } from "@shared/zodMessages";
import { requestIdMiddleware } from "./http";
import {
  analyzeHandler,
  getLatestHandler,
  itemBankHandler,
  submitHandler,
} from "./routes/assessments";
import { requireServiceToken, serviceTokenFromEnv } from "./serviceAuth";
import { createMemoryStore, type AssessmentStore } from "./store";

export function createApp(overrides?: { store?: AssessmentStore; serviceToken?: string }): Express {
  installZod3Messages();
  const app = express();
  const store = overrides?.store ?? createMemoryStore();
  app.use(requestIdMiddleware);
  app.use(express.json({ limit: "256kb" }));
  app.get("/health", (_req, res) => res.status(200).json({ status: "ok" }));
  app.get("/ready", (_req, res) => res.status(200).json({ status: "ok" }));
  app.use("/v1", requireServiceToken(overrides && "serviceToken" in overrides ? overrides.serviceToken : serviceTokenFromEnv()));
  app.get("/v1/skill-assessments/latest", getLatestHandler(store));
  app.post("/v1/skill-assessments", submitHandler(store));
  app.post("/v1/assessment/analyze", analyzeHandler(store));
  app.get("/v1/assessment/item-bank", itemBankHandler(store));
  return app;
}
