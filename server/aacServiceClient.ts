/**
 * Typed client for aac-service. Timeouts match auth-service (2s, 0 retries).
 */
import { aacBoardsResponseSchema, type AacBoardsResponse } from "@shared/aac-service/schemas";
import { MIN_SERVICE_TOKEN_LENGTH } from "@shared/service-auth/policy";
import { logger } from "./log";

export const AAC_TOTAL_TIMEOUT_MS = 2000;

export function getAacServiceUrl(): string | undefined {
  const raw = process.env.AAC_SERVICE_URL?.trim();
  return raw ? raw.replace(/\/$/, "") : undefined;
}

export function isAacViaService(): boolean {
  const raw = process.env.AAC_VIA_SERVICE?.trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes" || raw === "on";
}

/** Shared secret the /api/aac proxy presents to aac-service (X-Auxel-Service-Token). */
export function getAacServiceToken(): string | undefined {
  return process.env.AAC_SERVICE_TOKEN?.trim() || undefined;
}

/** Fail-closed at boot when AAC_VIA_SERVICE is on without a URL or service token. */
export function assertAacViaServicePolicy(): void {
  if (!isAacViaService()) return;
  if (!getAacServiceUrl()) {
    throw new Error(
      "AAC_VIA_SERVICE is enabled but AAC_SERVICE_URL is unset. Set the aac-service base URL or disable the flag.",
    );
  }
  const token = getAacServiceToken();
  if (!token) {
    throw new Error(
      "AAC_VIA_SERVICE is enabled but AAC_SERVICE_TOKEN is unset. aac-service rejects unauthenticated callers; set the shared service token or disable the flag.",
    );
  }
  // aac-service refuses to start with a shorter token, so the proxy would only ever see 502s.
  if (token.length < MIN_SERVICE_TOKEN_LENGTH) {
    throw new Error(`AAC_SERVICE_TOKEN must be at least ${MIN_SERVICE_TOKEN_LENGTH} characters (aac-service refuses to start with less).`);
  }
}

export async function fetchAacBoards(input: {
  childId: number;
  prevTileId?: string;
  fetchImpl?: typeof fetch;
}): Promise<AacBoardsResponse | null> {
  const base = getAacServiceUrl();
  if (!base) return null;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), AAC_TOTAL_TIMEOUT_MS);
  try {
    const qs = new URLSearchParams({ childId: String(input.childId) });
    if (input.prevTileId) qs.set("prevTileId", input.prevTileId);
    const res = await (input.fetchImpl ?? fetch)(`${base}/v1/boards?${qs}`, { signal: ac.signal });
    if (!res.ok) return null;
    const parsed = aacBoardsResponseSchema.safeParse(await res.json());
    if (!parsed.success) {
      logger.error({ event_type: "aac_via_service", kind: "contract_mismatch" }, "aac boards contract");
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
