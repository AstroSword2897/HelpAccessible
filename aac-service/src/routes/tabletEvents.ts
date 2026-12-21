import type { Request, Response } from "express";
import { validateTabletEventPayload } from "@shared/communicationBoards";
import { AAC_CATALOG_VERSION } from "@shared/aac-service/catalogVersion";
import { aacTabletEventIngestSchema } from "@shared/aac-service/schemas";
import type { TabletEventStore } from "../store";
import { requestIdOf } from "../http";

export function ingestHandler(store: TabletEventStore) {
  return async (req: Request, res: Response): Promise<void> => {
    const idempotency =
      req.header("idempotency-key")?.trim() ||
      (typeof req.body?.events?.[0]?.clientEventId === "string" ? req.body.events[0].clientEventId : "");
    if (!idempotency) {
      res.status(400).json({
        code: "validation_error",
        message: "Idempotency-Key or client_event_id is required",
        requestId: requestIdOf(req),
      });
      return;
    }

    const parsed = aacTabletEventIngestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: "validation_error",
        message: parsed.error.issues[0]?.message ?? "invalid body",
        requestId: requestIdOf(req),
      });
      return;
    }

    for (const event of parsed.data.events) {
      const check = validateTabletEventPayload(event);
      if (!check.ok) {
        res.status(400).json({ code: "validation_error", message: check.message, requestId: requestIdOf(req) });
        return;
      }
    }

    const result = await store.ingest(
      parsed.data.childId,
      parsed.data.events.map((e) => ({
        childId: parsed.data.childId,
        clientEventId: e.clientEventId,
        eventType: e.eventType,
        payload: {
          ...e.payload,
          catalogVersion:
            (typeof e.payload.catalogVersion === "string" && e.payload.catalogVersion) || AAC_CATALOG_VERSION,
        },
        occurredAt: e.occurredAt,
        catalogVersion: AAC_CATALOG_VERSION,
      })),
    );
    res.status(200).json({ accepted: result.accepted, deduped: result.deduped });
  };
}

export function listHandler(store: TabletEventStore) {
  return async (req: Request, res: Response): Promise<void> => {
    const childId = Number(req.query.childId);
    if (!Number.isInteger(childId) || childId <= 0) {
      res.status(400).json({
        code: "validation_error",
        message: "childId is required",
        requestId: requestIdOf(req),
      });
      return;
    }
    const events = await store.list(childId, {
      limit: req.query.limit ? Number(req.query.limit) : undefined,
      offset: req.query.offset ? Number(req.query.offset) : undefined,
      eventType: typeof req.query.eventType === "string" ? req.query.eventType : undefined,
    });
    res.status(200).json(events);
  };
}
