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
  // V1-9: the tablet reads its child's tile pictures; saving and removing stay caregiver-only.
  { method: "GET", path: "/api/tile-icons" },
  { method: "GET", path: "/api/tile-icons/:tileId/image" },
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
  // AU-PLAY-05: the child earns collectibles and picks cosmetic presets on their own device.
  // The caregiver-only reset (POST /api/playtime/world-state/reset) is deliberately NOT here.
  { method: "POST", path: "/api/learn-and-play/world-state/progress" },
  { method: "POST", path: "/api/learn-and-play/world-state/customization" },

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
  // AUTHZ-1 F-1: the child's own safety signal ("not safe", "help" tiles) must work on a locked tablet.
  // The handler limits it to the pinned child (assertChildModeChild). Acknowledge/resolve/escalate/viewed
  // stay caregiver and therapist actions and are deliberately absent.
  { method: "POST", path: "/api/crisis/child-signal" },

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
  // AUTHZ-1 F-3: the tablet's voice telemetry (consent checked in the handler). Without it every event from a
  // locked tablet was refused and dropped, so speech failures there never reached monitoring.
  { method: "POST", path: "/api/voice-analytics/event" },

  // Parental controls read model for lock UI (pinIsSet / pinLockEnabled only — no secrets).
  // Without this, ChildModeLockedScreen cannot learn a PIN is required and offers exit-without-PIN.
  { method: "GET", path: "/api/parental-controls" },

  // The child tablet's own screen-time countdown/self-service (PIN-protected internally).
  { method: "POST", path: "/api/parental-controls/pin/verify" },
  // PIN-1 forgot PIN: a caregiver locked out by a forgotten PIN reaches these from the locked screen. Each needs the
  // signed-in account; setting a PIN needs a code emailed to the account. PUT …/pin stays refused in Child Mode.
  { method: "POST", path: "/api/parental-controls/pin/forgot" },
  { method: "POST", path: "/api/parental-controls/pin/reset" },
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

export function matchesAllowedRoute(
  method: string,
  path: string,
  allowed: ChildModeAllowedRoute[] = CHILD_MODE_ALLOWED_ROUTES,
): boolean {
  const pathSegments = path.split("/").filter(Boolean);
  return allowed.some((route) => {
    if (route.method !== "*" && route.method !== method) return false;
    const allowedSegments = route.path.split("/").filter(Boolean);
    return matchesSegments(pathSegments, allowedSegments);
  });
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

function asChildId(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : null;
}

/** The `:childId` path segment of the allowlisted route this request matched, if the route has one. */
function pathChildId(req: Request): number | null {
  const pathSegments = childModeRequestPath(req).split("/").filter(Boolean);
  const route = CHILD_MODE_ALLOWED_ROUTES.find(
    (r) => r.method === req.method && matchesSegments(pathSegments, r.path.split("/").filter(Boolean)),
  );
  const childSegment = route?.path.split("/").filter(Boolean).indexOf(":childId") ?? -1;
  return childSegment >= 0 ? asChildId(pathSegments[childSegment]) : null;
}

/** Writes whose child id is pinned rather than refused: a child's safety alert must always go through. */
const PIN_ON_WRITE_ROUTES: ReadonlySet<string> = new Set(["POST /api/crisis/child-signal"]);

/** True when the query or body names a child other than the pinned one. */
function namesAnotherChild(req: Request, pinnedChildId: number): boolean {
  const query = (req.query ?? {}) as Record<string, unknown>;
  const body = req.body as Record<string, unknown> | undefined;
  return [query.childId, body && typeof body === "object" ? body.childId : undefined]
    .map(asChildId)
    .some((id) => id !== null && id !== pinnedChildId);
}

/**
 * AUTHZ-1 F-6: on a locked tablet every `childId` in the query or body means the pinned child. A stale or
 * sibling id is replaced, never honoured: the tablet keeps working (its profile, and so its own child id,
 * come back as the pinned child) and no sibling record is read or written. The request's query and body are
 * replaced with copies; the originals are not edited.
 */
function pinChildIds(req: Request, pinnedChildId: number): void {
  const query = (req.query ?? {}) as Record<string, unknown>;
  if (query.childId !== undefined && asChildId(query.childId) !== pinnedChildId) {
    Object.defineProperty(req, "query", { value: { ...query, childId: String(pinnedChildId) }, configurable: true });
  }
  const body = req.body as Record<string, unknown> | undefined;
  if (body && typeof body === "object" && body.childId !== undefined && asChildId(body.childId) !== pinnedChildId) {
    req.body = { ...body, childId: pinnedChildId };
  }
}

/**
 * Mounted globally in server/routes.ts, right after session resolution. A session not in child
 * mode passes through untouched; one that is may only reach CHILD_MODE_ALLOWED_ROUTES.
 */
export function childModeGate(req: Request, res: Response, next: NextFunction): void {
  if (!req.childMode?.active) {
    next();
    return;
  }
  if (!matchesAllowedRoute(req.method, childModeRequestPath(req))) {
    recordChildModeBlocked("gate", req.method);
    res.status(403).json(CHILD_MODE_LOCKED_BODY);
    return;
  }
  // AUTHZ-1 F-6: an allowlisted route may only act on the pinned child, enforced here once for every route
  // rather than trusting each handler to call assertChildModeChild.
  // - Reads: a stale or sibling id is pinned, so the tablet's profile (and with it its own child id) corrects
  //   itself and Talk keeps working.
  // - Writes naming another child are refused: an explicit sibling write is never silently re-attributed.
  //   The safety signal is the exception: it is pinned, so a child's alert always goes through.
  // - A path id cannot be rewritten before routing, so a sibling id in the path is always refused.
  const pinned = req.childMode.childId;
  const fromPath = pathChildId(req);
  const isRead = req.method === "GET" || req.method === "HEAD";
  const pinsOnWrite = PIN_ON_WRITE_ROUTES.has(`${req.method} ${childModeRequestPath(req)}`);
  if (
    pinned == null ||
    (fromPath !== null && fromPath !== pinned) ||
    (!isRead && !pinsOnWrite && namesAnotherChild(req, pinned))
  ) {
    recordChildModeBlocked("gate", req.method);
    res.status(403).json(CHILD_MODE_OTHER_CHILD_BODY);
    return;
  }
  pinChildIds(req, pinned);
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

const CHILD_MODE_OTHER_CHILD_BODY = {
  error: { code: "CHILD_MODE_LOCKED", message: "This device is locked to a different child." },
} as const;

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
