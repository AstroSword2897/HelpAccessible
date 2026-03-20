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

export const server = setupServer(...authHandlers, ...childProfileHandlers);

beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

