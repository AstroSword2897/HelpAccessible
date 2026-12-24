import { describe, expect, it } from "vitest";
import { assertScenarioActionsAllowed, syntheticScenarioSchema } from "./scenario";

describe("synthetic scenario schema", () => {
  it("accepts a login catalog entry", () => {
    const parsed = syntheticScenarioSchema.parse({
      id: "caregiver.login",
      persona: "returning",
      goal: "Sign in and reach the dashboard",
      severity: "critical",
      schedule: "every_15m",
      steps: [{ action: "login" }, { action: "assert_dashboard" }],
    });
    expect(parsed.timeout_ms).toBe(120_000);
    assertScenarioActionsAllowed(parsed);
  });

  it("accepts expanded backend assertion kinds", () => {
    const parsed = syntheticScenarioSchema.parse({
      id: "caregiver.abc_log",
      persona: "returning",
      goal: "Log an ABC entry and confirm it persisted",
      steps: [{ action: "login" }, { action: "submit_abc_entry" }],
      assertions: {
        backend: [
          { kind: "abc_event_exists" },
          { kind: "parental_controls_ok" },
          { kind: "adaptive_state_ok" },
          { kind: "tablet_events_no_duplicate_client_ids" },
        ],
      },
    });
    expect(parsed.assertions.backend?.map((row) => row.kind)).toEqual([
      "abc_event_exists",
      "parental_controls_ok",
      "adaptive_state_ok",
      "tablet_events_no_duplicate_client_ids",
    ]);
  });

  // SYN-2: a synthetic SOS is allowed because a synthetic household's alerts are recorded and shown in app, never
  // emailed (1.3c, server/crisisAlerts.ts); invites stay denied; deleting an account is only for throwaway personas.
  const scenario = (persona: string, action: string) =>
    syntheticScenarioSchema.parse({ id: "guard.case", persona, goal: "guard case for the scenario rules", steps: [{ action }] });

  it("allows the synthetic SOS, whose alerts are never emailed", () => {
    expect(() => assertScenarioActionsAllowed(scenario("returning", "trigger_sos"))).not.toThrow();
  });

  it("still rejects therapist invites", () => {
    expect(() => assertScenarioActionsAllowed(scenario("returning", "send_therapist_invite"))).toThrow(/denied action/);
  });

  it("rejects deleting a pool account", () => {
    expect(() => assertScenarioActionsAllowed(scenario("power_user", "delete_account_ui"))).toThrow(/allowed only for personas disposable, fresh_signup/);
  });

  it("rejects resetting the PIN of a pool account (PIN-1)", () => {
    expect(() => assertScenarioActionsAllowed(scenario("power_user", "reset_pin_with_code"))).toThrow(/allowed only for personas disposable/);
    expect(() => assertScenarioActionsAllowed(scenario("disposable", "reset_pin_with_code"))).not.toThrow();
  });

  it("every catalog journey passes the rules", async () => {
    const { loadCatalog } = await import("../../test/synthetics/runner/loadCatalog");
    const catalog = loadCatalog(undefined);
    expect(catalog.length).toBeGreaterThanOrEqual(39);
    for (const s of catalog) expect(() => assertScenarioActionsAllowed(s), s.id).not.toThrow();
  });
});
