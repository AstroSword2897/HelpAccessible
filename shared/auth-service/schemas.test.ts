import { describe, expect, it } from "vitest";
import { authErrorSchema, sessionClaimsSchema } from "./schemas";

describe("auth-service wire schemas", () => {
  it("SessionClaims required fields match OpenAPI components.schemas.SessionClaims", () => {
    const parsed = sessionClaimsSchema.safeParse({
      userId: 1,
      email: "caregiver@example.com",
      role: "caregiver",
      sessionId: "sess_abc",
      requestId: "019fd4a0-0000-7000-8000-000000000002",
    });
    expect(parsed.success).toBe(true);
    expect(sessionClaimsSchema.safeParse({ ...parsed.data, name: "Caregiver" }).success).toBe(
      false,
    );
  });

  it("Error envelope is { code, message, requestId } with no extra keys", () => {
    const parsed = authErrorSchema.safeParse({
      code: "unauthorized",
      message: "Not signed in",
      requestId: "019fd4a0-0000-7000-8000-000000000011",
    });
    expect(parsed.success).toBe(true);
    expect(authErrorSchema.safeParse({ ...parsed.data, extra: true }).success).toBe(false);
  });
});
