/**
 * OBS-1 §2.1 (registry row 1): Talk ingest requests by what they were and how they ended. In Prometheus:
 * auxel_talk_operations_total{operation,outcome}, auxel_talk_operation_duration_seconds_*. Labels are fixed
 * sets; never a child id, word or text.
 */
import { metrics, type Counter, type Histogram } from "@opentelemetry/api";
import type { Response } from "express";
import { learnerSupportActionSchema } from "@shared/instructional-safety/learnerSupportActions";

export type TalkOperation = "tap" | "support" | "log";
export type TalkOutcome = "success" | "failure" | "rejected";

const CLIENT_ERROR_MIN = 400;
const SERVER_ERROR_MIN = 500;

let operations: Counter | undefined;
let duration: Histogram | undefined;

export function talkOutcomeForStatus(status: number): TalkOutcome {
  if (status >= SERVER_ERROR_MIN) return "failure";
  if (status >= CLIENT_ERROR_MIN) return "rejected";
  return "success";
}

/** A tablet request is `support` when every event in it is a learner-support request, otherwise `tap`. */
export function talkOperationForEvents(events: readonly { eventType: string }[]): TalkOperation {
  const allSupport = events.length > 0 && events.every((e) => learnerSupportActionSchema.safeParse(e.eventType).success);
  return allSupport ? "support" : "tap";
}

export function recordTalkOperation(operation: TalkOperation, outcome: TalkOutcome, seconds: number): void {
  operations ??= metrics.getMeter("auxel").createCounter("talk.operations", {
    description: "Talk ingest requests (tablet events, session logs) by operation and outcome",
  });
  duration ??= metrics.getMeter("auxel").createHistogram("talk.operation_duration", {
    description: "Talk ingest request duration",
    unit: "s",
  });
  const attributes = { operation, outcome };
  operations.add(1, attributes);
  duration.record(seconds, attributes);
}

/**
 * Times a Talk request and records it when the response finishes. `res.locals.talkOperation` may refine the
 * operation once the body is parsed; until then `fallback` is used (e.g. a body that fails validation).
 */
export function timeTalkRequest(res: Response, fallback: TalkOperation): void {
  const startedAt = process.hrtime.bigint();
  res.once("finish", () => {
    const seconds = Number(process.hrtime.bigint() - startedAt) / 1e9;
    const operation = (res.locals.talkOperation as TalkOperation | undefined) ?? fallback;
    recordTalkOperation(operation, talkOutcomeForStatus(res.statusCode), seconds);
  });
}
