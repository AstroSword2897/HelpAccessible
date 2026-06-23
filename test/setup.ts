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
      schemaVersion: 1,
      sequenceNumber: 0,
      state: {
        schemaVersion: 1,
        communicationAccess: 0.3,
        regulationStability: 0.8,
        sensoryLoad: {
          sound: 0.2,
          visual: 0.2,
          haptic: 0.2,
        },
        cognitiveProcessingSpeed: 0.5,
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
      schemaVersion: 1,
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
        cognitiveLoadScore: 0.4,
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

export const server = setupServer(...authHandlers, ...childProfileHandlers, ...adaptiveHandlers);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

