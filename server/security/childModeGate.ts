import type { NextFunction, Request, Response } from "express";
import { recordChildModeBlocked } from "../observability/metrics";

export type ChildModeAllowedRoute = {
  /** "*" matches any method (used for the AAC proxy, which forwards every verb). */
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "*";
  /** ":param" segments match any single segment; a trailing "*" segment matches the rest of the path. */
  path: string;
};

/**
 * Fail-closed allowlist for API calls made while a session is in child mode (AU-PLAY-01).
 * Anything not explicitly listed here is denied — a new caregiver-only route added later is
 * safe by default, unlike an opt-in per-route check that's easy to forget.
 *
 * Audited file-by-file against every register*Routes(app) call in server/routes.ts. See
 * shared/routes.ts for the api.* path constants; a few routes (learn-and-play, play-comm) are
 * registered with literal path strings rather than api.* constants and are listed literally.
 */
export const CHILD_MODE_ALLOWED_ROUTES: ChildModeAllowedRoute[] = [
  // Playtime session lifecycle + the child-mode escape hatch itself.
  { method: "POST", path: "/api/playtime/session/start" },
  { method: "POST", path: "/api/playtime/session/activate" },
  { method: "POST", path: "/api/playtime/session/heartbeat" },
  { method: "POST", path: "/api/playtime/session/end" },
  { method: "GET", path: "/api/playtime/session/status" },
  // Read-only, minimal projection of caregiver Playtime settings the tablet must apply (AU-PLAY-02).
  { method: "GET", path: "/api/playtime/settings/child-view" },
  { method: "GET", path: "/api/child-mode/status" },
  { method: "POST", path: "/api/child-mode/exit" },

  // Learn & Play gameplay (not telemetry/mismatch-override — clinical/override actions).
  { method: "GET", path: "/api/learn-and-play/config" },
  { method: "GET", path: "/api/learn-and-play/stars" },
  { method: "GET", path: "/api/learn-and-play/projection" },
  { method: "POST", path: "/api/learn-and-play/trials" },
  { method: "GET", path: "/api/learn-and-play/theme-resolution" },
  // PUT /api/learn-and-play/theme-preference is deliberately absent: it is a caregiver setting.
  { method: "POST", path: "/api/learn-and-play/rum" },
  { method: "GET", path: "/api/learn-and-play/world-state" },
  { method: "POST", path: "/api/learn-and-play/world-state/visit" },

  // Play-comm / AAC (child-originated actions only — not partner-response or support-plan writes).
  { method: "POST", path: "/api/play-comm/messages/draft" },
  { method: "POST", path: "/api/play-comm/messages/:id/send" },
  { method: "GET", path: "/api/play-comm/messages/:id/draft" },
  { method: "GET", path: "/api/play-comm/aac/shadow" },
  { method: "GET", path: "/api/play-comm/aac/expansions" },
  { method: "POST", path: "/api/play-comm/events/repair" },
  { method: "POST", path: "/api/play-comm/events/functional-support" },
  { method: "GET", path: "/api/play-comm/events/functional-support" },
  { method: "GET", path: "/api/play-comm/support-plans/:childId" },
  { method: "GET", path: "/api/aac/v1/boards" },
  { method: "GET", path: "/api/aac/v1/tablet-events" },
  { method: "POST", path: "/api/aac/v1/tablet-events" },

  // Child profile — GET always; PUT is additionally field-restricted inside the handler.
  { method: "GET", path: "/api/child-profile" },
  { method: "PUT", path: "/api/child-profile" },

  // Tablet plumbing the child device drives itself.
  { method: "POST", path: "/api/tablet/events" },
  { method: "POST", path: "/api/session-logs" },
  { method: "GET", path: "/api/prompts" },
  { method: "POST", path: "/api/behavior-events" },

  // Adaptive engine + TTS (drives tablet UI/voice).
  { method: "GET", path: "/api/adaptive/state" },
  { method: "GET", path: "/api/adaptive/history" },
  { method: "POST", path: "/api/adaptive/event" },
  { method: "GET", path: "/api/voice/health" },
  { method: "POST", path: "/api/voice/warmup" },
  { method: "POST", path: "/api/voice/prepare-speakable" },
  { method: "POST", path: "/api/voice/speak" },
  { method: "POST", path: "/api/voice/speak/stream" },
  { method: "GET", path: "/api/communication/voice-sample" },

  // Parental controls read model for lock UI (pinIsSet / pinLockEnabled only — no secrets).
  // Without this, ChildModeLockedScreen cannot learn a PIN is required and offers exit-without-PIN.
  { method: "GET", path: "/api/parental-controls" },

  // The child tablet's own screen-time countdown/self-service (PIN-protected internally).
  { method: "POST", path: "/api/parental-controls/pin/verify" },
  { method: "POST", path: "/api/parental-controls/usage" },
  { method: "GET", path: "/api/parental-controls/usage/status" },
  { method: "POST", path: "/api/parental-controls/usage/grant" },

  { method: "GET", path: "/api/auth/me" },
  // Logout is NOT allowlisted: ending the session would let a child leave Child Mode without a PIN.
  // Caregiver must exit Child Mode (PIN) first, then logout.
  // Login stays allowlisted so a wiped/stuck session can sign in again on a dedicated device.
  { method: "POST", path: "/api/auth/login" },
  // Signup / password-reset are caregiver account lifecycle — blocked while Child Mode is active.
];

function matchesSegments(methodSegments: string[], allowedSegments: string[]): boolean {
  for (let i = 0; i < allowedSegments.length; i += 1) {
    const allowed = allowedSegments[i];
    if (allowed === "*") return true; // wildcard tail: matches this and everything below
    if (i >= methodSegments.length) return false;
    if (allowed.startsWith(":")) continue;
    if (allowed !== methodSegments[i]) return false;
  }
  return methodSegments.length === allowedSegments.length;
}

/** The allowlist entry a request matches, if any. */
export function findAllowedRoute(
  method: string,
  path: string,
  allowed: ChildModeAllowedRoute[] = CHILD_MODE_ALLOWED_ROUTES,
): ChildModeAllowedRoute | undefined {
  const pathSegments = path.split("/").filter(Boolean);
  return allowed.find((route) => {
    if (route.method !== "*" && route.method !== method) return false;
    const allowedSegments = route.path.split("/").filter(Boolean);
    return matchesSegments(pathSegments, allowedSegments);
  });
}

export function matchesAllowedRoute(
  method: string,
  path: string,
  allowed: ChildModeAllowedRoute[] = CHILD_MODE_ALLOWED_ROUTES,
): boolean {
  return findAllowedRoute(method, path, allowed) !== undefined;
}

/**
 * Every child id a request names: query `childId` (each value, if repeated), JSON body `childId`,
 * and the path segment matched by a `:childId` placeholder in its allowlist entry. Values are
 * returned as given; the caller decides whether each one is the pinned child.
 */
export function requestedChildIds(
  req: Pick<Request, "query" | "body">,
  path: string,
  route: ChildModeAllowedRoute,
): unknown[] {
  const ids: unknown[] = [];
  const fromQuery = (req.query as Record<string, unknown> | undefined)?.childId;
  if (fromQuery !== undefined) ids.push(...(Array.isArray(fromQuery) ? fromQuery : [fromQuery]));
  const body = req.body as Record<string, unknown> | undefined;
  if (body && typeof body === "object" && !Array.isArray(body) && body.childId !== undefined) ids.push(body.childId);
  const routeSegments = route.path.split("/").filter(Boolean);
  const pathSegments = path.split("/").filter(Boolean);
  routeSegments.forEach((segment, i) => {
    if (segment === ":childId" && pathSegments[i] !== undefined) ids.push(pathSegments[i]);
  });
  return ids;
}

/** True only for the pinned child's id, written as a number or as a plain integer string. */
function isPinnedChildId(value: unknown, pinned: number): boolean {
  if (typeof value === "number") return value === pinned;
  return typeof value === "string" && /^\d+$/.test(value) && Number(value) === pinned;
}

/**
 * Path the allowlist is written against (`/api/...`).
 * When the gate is mounted at `/api`, Express sets `req.path` to the remainder
 * (`/auth/login`); join `baseUrl` so production matches the same strings as tests.
 */
export function childModeRequestPath(req: { baseUrl?: string; path: string }): string {
  const joined = `${req.baseUrl ?? ""}${req.path || ""}`;
  if (!joined) return "/";
  return joined.startsWith("/") ? joined : `/${joined}`;
}

const CHILD_MODE_LOCKED_BODY = {
  error: {
    code: "CHILD_MODE_LOCKED",
    message: "Not available while a child is using this tablet.",
  },
} as const;

const CHILD_MODE_OTHER_CHILD_BODY = {
  error: { code: "CHILD_MODE_LOCKED", message: "This device is locked to a different child." },
} as const;

/**
 * Mounted globally in server/routes.ts, right after session resolution (and after body parsing).
 * A session not in child mode passes through untouched; one that is may only reach
 * CHILD_MODE_ALLOWED_ROUTES, and only for the child it is pinned to: any child id the request
 * names (query, body, :childId segment) must be that child (VERIFY-1). This is the single
 * enforcement point, so a new allowlisted route can't forget it; handlers may still call
 * assertChildModeChild as a second check.
 */
export function childModeGate(req: Request, res: Response, next: NextFunction): void {
  if (!req.childMode?.active) {
    next();
    return;
  }
  const path = childModeRequestPath(req);
  const route = findAllowedRoute(req.method, path);
  if (!route) {
    recordChildModeBlocked("gate", req.method);
    res.status(403).json(CHILD_MODE_LOCKED_BODY);
    return;
  }
  const pinned = req.childMode.childId;
  const named = requestedChildIds(req, path, route);
  if (named.length > 0 && (pinned == null || !named.every((id) => isPinnedChildId(id, pinned)))) {
    recordChildModeBlocked("gate", req.method);
    res.status(403).json(CHILD_MODE_OTHER_CHILD_BODY);
    return;
  }
  next();
}

/**
 * Defense in depth for caregiver-write handlers: refuses a child-mode session even if the route
 * were ever added to the allowlist by mistake. assertChildAccess alone can't do this — a child-mode
 * session still carries the caregiver's role. Returns false (and responds 403) when locked.
 */
export function assertNotChildMode(req: Request, res: Response): boolean {
  if (!req.childMode?.active) return true;
  recordChildModeBlocked("handler", req.method);
  res.status(403).json(CHILD_MODE_LOCKED_BODY);
  return false;
}

/**
 * For allowlisted child-mode routes that take a childId: the tablet may only act on the child
 * pinned to its session. assertChildAccess can't catch a sibling — a child-mode session still
 * carries the caregiver's role, and the caregiver owns both children. Returns false (and
 * responds 403) when a child-mode session names a different child.
 */
export function assertChildModeChild(req: Request, res: Response, childId: number): boolean {
  if (!req.childMode?.active || req.childMode.childId === childId) return true;
  recordChildModeBlocked("handler", req.method);
  res.status(403).json(CHILD_MODE_OTHER_CHILD_BODY);
  return false;
}
