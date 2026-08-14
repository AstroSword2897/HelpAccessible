import { z } from "zod";

/** Session log structured payload v1 — business fields live here; `details` is a human summary only. */
export const sessionLogPayloadV1Schema = z
  .object({
    v: z.literal(1),
    boardId: z.string().optional(),
    text: z.string().optional(),
    kind: z.string().optional(),
    promptText: z.string().optional(),
    selectedAnswer: z.string().optional(),
    correct: z.boolean().optional(),
    domainId: z.string().optional(),
    label: z.string().optional(),
    completedCount: z.number().int().nonnegative().optional(),
    rawDetails: z.string().optional(),
    parseStatus: z.enum(["ok", "unparsed"]).optional(),
  })
  .strict();

export type SessionLogPayloadV1 = z.infer<typeof sessionLogPayloadV1Schema>;

export function parseSessionLogPayload(raw: unknown): SessionLogPayloadV1 | null {
  const parsed = sessionLogPayloadV1Schema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Best-effort backfill from legacy free-text details. */
export function payloadFromDetails(eventType: string, details: string): SessionLogPayloadV1 {
  const trimmed = details.trim();
  if (eventType === "communication") {
    const colon = trimmed.indexOf(": ");
    if (colon > 0) {
      return {
        v: 1,
        label: trimmed.slice(0, colon),
        text: trimmed.slice(colon + 2),
        parseStatus: "ok",
      };
    }
    return { v: 1, text: trimmed, parseStatus: "ok" };
  }
  if (eventType === "prompt_response") {
    const arrow = trimmed.indexOf(" -> ");
    if (arrow > 0) {
      return {
        v: 1,
        promptText: trimmed.slice(0, arrow),
        selectedAnswer: trimmed.slice(arrow + 4),
        parseStatus: "ok",
      };
    }
  }
  if (eventType === "prompt_started") {
    const prefix = trimmed.match(/^(?:Lesson started|Next prompt):\s*(.+)$/i);
    if (prefix) return { v: 1, promptText: prefix[1], parseStatus: "ok" };
  }
  if (eventType === "prompt_completed") {
    const m = trimmed.match(/Completed\s+(\d+)/i);
    if (m) return { v: 1, completedCount: Number(m[1]), parseStatus: "ok" };
  }
  if (eventType === "game_started") {
    const m = trimmed.match(/Galaxy domain selected:\s*(.+)$/i);
    if (m) return { v: 1, label: m[1], parseStatus: "ok" };
  }
  return { v: 1, rawDetails: trimmed, parseStatus: "unparsed" };
}
