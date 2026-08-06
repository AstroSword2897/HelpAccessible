/**
 * Routes the monolith calls once it's pointed at voice-api instead of its
 * own in-process sample/telemetry/pronunciation code. All are token
 * authenticated the same way as the existing TTS proxy routes.
 */
import { z } from "zod";
import express, { type Express, type Request, type RequestHandler, type Response } from "express";
import { deleteVoiceSample, getVoiceSample, storeVoiceSample } from "./samples";
import { recordSystemEvent, recordUsageEvent } from "./telemetry";
import {
  deletePronunciationOverride,
  listPronunciationOverrides,
  upsertPronunciationOverride,
} from "./pronunciation";
import { VoiceDatabaseUnavailableError } from "./db";

const pronunciationUpsertSchema = z.object({
  childId: z.number().int().positive().nullable(),
  term: z.string().min(1),
  spoken: z.string().min(1),
  category: z.enum(["medical", "aac", "medication", "name", "location", "general"]).optional(),
  verified: z.boolean().optional(),
  source: z.enum(["seed", "caregiver", "g2p_cache"]).optional(),
});

function parsePositiveInt(raw: string | string[] | undefined): number | null {
  if (typeof raw !== "string") return null;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : null;
}

async function handle(response: Response, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (error) {
    if (error instanceof VoiceDatabaseUnavailableError) {
      response.status(503).json({ error: "voice database not configured" });
      return;
    }
    if (error instanceof z.ZodError) {
      response.status(400).json({ error: "invalid request", details: error.issues });
      return;
    }
    const status =
      typeof error === "object" && error !== null && "status" in error && typeof error.status === "number"
        ? error.status
        : 500;
    response.status(status).json({ error: error instanceof Error ? error.message : "internal error" });
  }
}

export function registerInternalVoiceRoutes(app: Express, requireToken: RequestHandler): void {
  app.get("/internal/samples/:childId", requireToken, (request: Request, response: Response) =>
    void handle(response, async () => {
      const childId = parsePositiveInt(request.params.childId);
      if (childId == null) return void response.status(400).json({ error: "invalid childId" });
      const sample = await getVoiceSample(childId);
      if (!sample) return void response.status(404).json({ error: "not found" });
      response.status(200).setHeader("content-type", sample.mime);
      response.send(sample.buffer);
    }),
  );

  app.put(
    "/internal/samples/:childId",
    requireToken,
    express.raw({ type: () => true, limit: "7mb" }),
    (request: Request, response: Response) =>
      void handle(response, async () => {
        const childId = parsePositiveInt(request.params.childId);
        if (childId == null) return void response.status(400).json({ error: "invalid childId" });
        const contentType = request.header("content-type");
        if (!contentType) return void response.status(400).json({ error: "content-type is required" });
        await storeVoiceSample(childId, request.body as Buffer, contentType);
        response.status(204).end();
      }),
  );

  app.delete("/internal/samples/:childId", requireToken, (request: Request, response: Response) =>
    void handle(response, async () => {
      const childId = parsePositiveInt(request.params.childId);
      if (childId == null) return void response.status(400).json({ error: "invalid childId" });
      await deleteVoiceSample(childId);
      response.status(204).end();
    }),
  );

  app.post(
    "/internal/telemetry/usage-events",
    requireToken,
    express.json(),
    (request: Request, response: Response) =>
      void handle(response, async () => {
        const result = await recordUsageEvent(request.body);
        response.status(200).json(result);
      }),
  );

  app.post(
    "/internal/telemetry/system-events",
    requireToken,
    express.json(),
    (request: Request, response: Response) =>
      void handle(response, async () => {
        await recordSystemEvent(request.body);
        response.status(204).end();
      }),
  );

  app.get("/internal/pronunciation-overrides", requireToken, (request: Request, response: Response) =>
    void handle(response, async () => {
      const raw = request.query.childId;
      const childId = typeof raw === "string" ? parsePositiveInt(raw) : null;
      if (typeof raw === "string" && childId == null) {
        return void response.status(400).json({ error: "invalid childId" });
      }
      const rows = await listPronunciationOverrides(childId);
      response.status(200).json(rows);
    }),
  );

  app.post(
    "/internal/pronunciation-overrides",
    requireToken,
    express.json(),
    (request: Request, response: Response) =>
      void handle(response, async () => {
        const input = pronunciationUpsertSchema.parse(request.body);
        const row = await upsertPronunciationOverride(input);
        response.status(200).json(row);
      }),
  );

  app.delete(
    "/internal/pronunciation-overrides/:id",
    requireToken,
    (request: Request, response: Response) =>
      void handle(response, async () => {
        const id = parsePositiveInt(request.params.id);
        const raw = request.query.childId;
        const childId = typeof raw === "string" ? parsePositiveInt(raw) : null;
        if (id == null || childId == null) {
          return void response.status(400).json({ error: "id and childId query param are required" });
        }
        const deleted = await deletePronunciationOverride(id, childId);
        response.status(deleted ? 204 : 404).end();
      }),
  );
}
