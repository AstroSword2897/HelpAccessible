import "@testing-library/jest-dom/vitest";
import { afterAll, afterEach, beforeAll } from "vitest";
import { setupServer } from "msw/node";
import { http, HttpResponse } from "msw";

// Default MSW handlers for common authenticated flows.
// Individual tests can override by calling server.use(...)
const authHandlers = [
  http.get("/api/auth/me", () =>
    HttpResponse.json(
      {
        user: { id: 1, email: "test@example.com", name: "Test" },
        children: [{ id: 1, name: "My child" }],
        defaultChildId: 1,
      },
      { status: 200 },
    ),
  ),
];

let profile = {
  id: 1,
  userId: 1,
  name: "My child",
  avatar: "default-avatar.png",
  theme: "playful",
  complexityLevel: 1,
  interfaceType: "hybrid",
  sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
  communicationBoard: { icons: {} as Record<string, string> },
};

const childProfileHandlers = [
  http.get("/api/child-profile", () => HttpResponse.json(profile, { status: 200 })),
  http.put("/api/child-profile", async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    profile = {
      ...profile,
      ...(typeof body.name === "string" ? { name: body.name } : {}),
      ...(typeof body.theme === "string" ? { theme: body.theme } : {}),
      ...(typeof body.complexityLevel === "number" ? { complexityLevel: body.complexityLevel } : {}),
      ...(typeof body.interfaceType === "string" ? { interfaceType: body.interfaceType } : {}),
      ...(typeof body.sensoryPreferences === "object" && body.sensoryPreferences
        ? { sensoryPreferences: body.sensoryPreferences as any }
        : {}),
      ...(typeof body.communicationBoard === "object" && body.communicationBoard
        ? { communicationBoard: body.communicationBoard as any }
        : {}),
    };
    return HttpResponse.json(profile, { status: 200 });
  }),
];

function adaptiveReadModel(childId = 1) {
  return {
    snapshot: {
      childId,
      schemaVersion: 2,
      sequenceNumber: 0,
      state: {
        schemaVersion: 2,
        communicationAccess: 0.3,
        regulationStability: 0.8,
        sensoryLoad: {
          sound: 0.2,
          visual: 0.2,
          haptic: 0.2,
        },
        presentationPacePreset: 0.5,
        executiveFunctionSupportNeed: 0.7,
        interactionTolerance: 0.6,
        transitionReadiness: 0.7,
        sessionDemand: 0.2,
        supports: {
          audioEnabled: true,
          vibrationEnabled: true,
          visualFeedbackEnabled: true,
          choiceLimitCap: 4,
        },
      },
      lastEventId: `baseline-${childId}`,
      lastEventType: "BASELINE_INITIALIZED",
      createdAtMs: 1_717_000_000_000,
    },
    uiContract: {
      childId,
      schemaVersion: 2,
      landscape: "ADAPTIVE_DEFAULT",
      interactionDensity: "medium",
      sensoryIntensity: "medium",
      allowedActions: ["communicate", "playVoice", "openAsl", "startPrompts", "startGames"],
      forbiddenActions: [],
      visibleModes: ["communicate", "prompts", "games"],
      maxSimultaneousChoices: 4,
      singleFocus: false,
      transitionGate: false,
      communicationAlwaysAvailable: true,
      audioEnabled: true,
      vibrationEnabled: true,
      visualFeedbackEnabled: true,
      metrics: {
        sessionLoadScore: 0.4,
        stabilityIndex: 0.7,
        adaptationConsistencyScore: 0.6,
        communicationSuccessRate: 0.3,
        safetyViolationCount: 0,
      },
    },
    audit: null,
  };
}

const adaptiveHandlers = [
  http.get("/api/adaptive/state", ({ request }) => {
    const url = new URL(request.url);
    const childId = Number(url.searchParams.get("childId") ?? "1");
    return HttpResponse.json(adaptiveReadModel(childId), { status: 200 });
  }),
  http.get("/api/adaptive/history", () => HttpResponse.json([], { status: 200 })),
  http.post("/api/adaptive/event", async ({ request }) => {
    const body = (await request.json()) as { childId?: number };
    return HttpResponse.json(adaptiveReadModel(body.childId ?? 1), { status: 201 });
  }),
];

/** Default: no PIN, no lock, no usage restriction — matches an opted-out caregiver. */
const parentalControlsHandlers = [
  http.get("/api/parental-controls", () =>
    HttpResponse.json({ pinIsSet: false, pinLockEnabled: false }, { status: 200 }),
  ),
  http.get("/api/parental-controls/usage/status", () =>
    HttpResponse.json({ locked: false, reason: null, remainingMinutesToday: null }, { status: 200 }),
  ),
  http.post("/api/parental-controls/usage", () =>
    HttpResponse.json({ locked: false, reason: null, remainingMinutesToday: null }, { status: 200 }),
  ),
];

/** Default: Playtime fully enabled, no restrictions — matches an opted-out caregiver. */
const playtimeSettingsHandlers = [
  // Tablet view of caregiver Playtime settings (AU-PLAY-02): defaults (everything allowed).
  http.get("/api/playtime/settings/child-view", ({ request }) =>
    HttpResponse.json({
      childId: Number(new URL(request.url).searchParams.get("childId")) || 1,
      allowedDomainIds: null,
      sensoryIntensity: "standard",
      reducedMotion: false,
      soundEnabled: true,
      requiredSubdomainIds: [],
    }),
  ),
  http.get("/api/playtime/settings", () =>
    HttpResponse.json(
      {
        childId: 1,
        playtimeEnabled: true,
        allowedWorldIds: ["train_station", "dino_dig"],
        allowedDomainIds: [
          "communication",
          "social",
          "daily_living",
          "self_regulation",
          "play_leisure",
          "motor",
          "learning",
          "interests_affinities",
        ],
        sessionDurationMinutes: null,
        sensoryIntensity: "standard",
        reducedMotion: false,
        soundEnabled: true,
        allowedCommunicationModalities: [
          "spoken",
          "aac_symbol",
          "typed",
          "photo",
          "gesture",
          "manual_sign",
          "object",
          "partner_assisted",
          "precomposed_phrase",
        ],
        requiredSubdomainIds: [],
      },
      { status: 200 },
    ),
  ),
];

/** Default: not in child mode — matches every existing test that doesn't opt in. */
const childModeHandlers = [
  http.get("/api/child-mode/status", () => HttpResponse.json({ active: false, childId: null }, { status: 200 })),
  http.post("/api/child-mode/enter", () => HttpResponse.json({ active: true, childId: 1 }, { status: 200 })),
  http.post("/api/child-mode/exit", () => HttpResponse.json({ active: false, childId: null }, { status: 200 })),
];

/**
 * Default: already at Train Station, both locations unlocked/playable — matches every existing
 * test written before AU-PLAY-03, which all assume the galaxy renders immediately rather than
 * the first-visit Playtime Universe Map. Tests that specifically exercise the cold-start /
 * first-visit path override this locally.
 */
const learnAndPlayWorldStateHandlers = [
  http.get("/api/learn-and-play/world-state", () =>
    HttpResponse.json(
      {
        completedActivityCount: 3,
        countsByLocation: { train_station: 3, dino_dig: 0 },
        unlockedLocationIds: ["train_station", "dino_dig"],
        unlockedObjectIds: [],
        playableLocationIds: ["train_station", "dino_dig"],
        locationStates: { train_station: "playable", dino_dig: "playable" },
        lastVisitedLocationId: "train_station",
      },
      { status: 200 },
    ),
  ),
  http.post("/api/learn-and-play/world-state/visit", async ({ request }) => {
    const body = (await request.json()) as { locationId: "train_station" | "dino_dig" | null };
    return HttpResponse.json(
      {
        completedActivityCount: 3,
        countsByLocation: { train_station: 3, dino_dig: 0 },
        unlockedLocationIds: ["train_station", "dino_dig"],
        unlockedObjectIds: [],
        playableLocationIds: ["train_station", "dino_dig"],
        locationStates: { train_station: "playable", dino_dig: "playable" },
        lastVisitedLocationId: body.locationId,
      },
      { status: 200 },
    );
  }),
];

export const server = setupServer(
  ...authHandlers,
  ...childProfileHandlers,
  ...adaptiveHandlers,
  ...parentalControlsHandlers,
  ...playtimeSettingsHandlers,
  ...childModeHandlers,
  ...learnAndPlayWorldStateHandlers,
  http.get("/api/play-comm/support-plans/:childId", () =>
    HttpResponse.json({ childId: 1, plans: [] }, { status: 200 }),
  ),
  http.post("/api/play-comm/events/repair", () =>
    HttpResponse.json({ id: "1", accepted: 1, eventType: "repair_action_used" }, { status: 201 }),
  ),
  http.get("/api/play-comm/events/functional-support", () =>
    HttpResponse.json({ childId: 1, events: [] }, { status: 200 }),
  ),
  http.post("/api/play-comm/events/functional-support", () =>
    HttpResponse.json({ id: "1", accepted: 1, eventType: "functional_support_requested" }, { status: 201 }),
  ),
  http.post("/api/play-comm/events/partner-response", () =>
    HttpResponse.json({ id: "1", accepted: 1, eventType: "partner_response_recorded" }, { status: 201 }),
  ),
  http.post("/api/play-comm/messages/draft", async ({ request }) => {
    const body = (await request.json()) as { id?: string; segments?: unknown[] };
    const id = typeof body.id === "string" && body.id ? body.id : "draft-1";
    return HttpResponse.json(
      {
        id,
        childId: "1",
        sessionId: "s",
        deviceId: "web",
        segments: body.segments ?? [],
        childConfirmed: true,
        outputMode: "both",
        createdAt: "2026-08-27T00:00:00.000Z",
        status: "draft",
      },
      { status: body.id ? 200 : 201 },
    );
  }),
  http.post("/api/play-comm/messages/:id/send", ({ params }) =>
    HttpResponse.json(
      {
        id: String(params.id),
        childId: "1",
        sessionId: "s",
        deviceId: "web",
        segments: [],
        childConfirmed: true,
        outputMode: "both",
        createdAt: "2026-08-27T00:00:00.000Z",
        status: "sent",
      },
      { status: 200 },
    ),
  ),
  http.post("/api/learn-and-play/functional-support-events", () =>
    HttpResponse.json({ code: "GONE" }, { status: 410 }),
  ),
);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

