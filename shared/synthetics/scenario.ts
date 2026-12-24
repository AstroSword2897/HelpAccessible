import { z } from "zod";

/**
 * Pool personas are provisioned once and leased; `disposable` accounts are made per run and deleted by the
 * journey (1.3d); `fresh_signup` has no account at all: the runner makes a reserved address per run (1.3a).
 */
export const SYNTHETIC_POOL_PERSONAS = ["new_caregiver", "returning", "power_user", "therapist"] as const;
export const SYNTHETIC_PERSONAS = [...SYNTHETIC_POOL_PERSONAS, "disposable", "fresh_signup"] as const;
export type SyntheticPersona = (typeof SYNTHETIC_PERSONAS)[number];
export type SyntheticPoolPersona = (typeof SYNTHETIC_POOL_PERSONAS)[number];
/** Personas a `synthetic_accounts` row can hold (migration 082). */
export type StoredSyntheticPersona = SyntheticPoolPersona | "disposable";

export const SYNTHETIC_SCHEDULES = ["every_15m", "hourly", "nightly", "on_deploy"] as const;
export type SyntheticSchedule = (typeof SYNTHETIC_SCHEDULES)[number];

export const SYNTHETIC_SEVERITIES = ["critical", "major", "exploratory"] as const;

/** Never allowed: synthetic accounts are refused invites, and an invite token travels only by email. */
const DENIED_ACTIONS = ["therapist_invite"] as const;
/**
 * Allowed only for these personas, so a journey can never delete a pool account. Crisis actions (`sos`, `crisis`)
 * are allowed for every persona: a synthetic household's alerts are recorded and shown in app, never emailed (1.3c).
 */
const PERSONA_ONLY_ACTIONS: Record<string, readonly SyntheticPersona[]> = {
  delete_account: ["disposable", "fresh_signup"],
  // PIN-1: changes the account's PIN, which every pool journey uses.
  reset_pin: ["disposable"],
};

export const SYNTHETIC_TESTERS = [
  "functional",
  "adversarial",
  "ux",
  "a11y",
  "boundary",
  "spec",
  "security",
  "regression",
] as const;
export type SyntheticTester = (typeof SYNTHETIC_TESTERS)[number];

export const syntheticStepSchema = z.object({
  action: z.string().min(1).max(80),
  args: z.record(z.string(), z.unknown()).optional(),
  adversarial_hint: z.string().max(200).optional(),
});

export const syntheticScenarioSchema = z.object({
  id: z.string().min(3).max(80),
  name: z.string().min(1).max(120).optional(),
  persona: z.enum(SYNTHETIC_PERSONAS),
  tester: z.enum(SYNTHETIC_TESTERS).default("functional"),
  goal: z.string().min(8).max(400),
  severity: z.enum(SYNTHETIC_SEVERITIES).default("critical"),
  timeout_ms: z.number().int().min(5_000).max(300_000).default(120_000),
  schedule: z.enum(SYNTHETIC_SCHEDULES).default("hourly"),
  spec_refs: z.array(z.string().max(120)).optional(),
  adversarial_hints: z.array(z.string().max(200)).optional(),
  invariants: z.array(z.string().max(200)).optional(),
  steps: z.array(syntheticStepSchema).min(1).max(40),
  assertions: z.object({
    http_5xx: z.number().int().min(0).default(0),
    console_errors: z.number().int().min(0).default(0),
    ui: z.array(z.object({
      role: z.string().optional(),
      name: z.string().optional(),
      url: z.string().optional(),
    })).optional(),
    backend: z.array(z.object({
      kind: z.enum([
        "child_profile_exists",
        "session_logs_nonempty",
        "auth_me",
        "behavior_recommendations_ok",
        "abc_event_exists",
        "parental_controls_ok",
        "adaptive_state_ok",
        "tablet_events_no_duplicate_client_ids",
        // Plan 1.3 (test/synthetics/actions/v1Journeys.ts V1_BACKEND_CHECKS).
        "care_plan_item_exists",
        "intervention_completion_exists",
        "crisis_event_acknowledged",
        "login_refused",
        "old_password_refused",
        "old_pin_refused",
        "therapist_link_exists",
        "user_exists",
        "assessment_saved",
        // Feedback consolidation package 6 (test/synthetics/actions/feedbackJourneys.ts FEEDBACK_BACKEND_CHECKS).
        "outcome_report_recorded",
        "completion_linked_to_plan_item",
        "review_request_open",
        "therapist_review_recorded",
      ]),
    })).optional(),
  }).default({ http_5xx: 0, console_errors: 0 }),
});

export type SyntheticScenario = z.infer<typeof syntheticScenarioSchema>;

export function assertScenarioActionsAllowed(scenario: SyntheticScenario): void {
  for (const step of scenario.steps) {
    const name = step.action.toLowerCase();
    if (DENIED_ACTIONS.some((denied) => name.includes(denied))) {
      throw new Error(`Scenario ${scenario.id} uses denied action ${step.action}`);
    }
    for (const [action, personas] of Object.entries(PERSONA_ONLY_ACTIONS)) {
      if (name.includes(action) && !personas.includes(scenario.persona)) {
        throw new Error(`Scenario ${scenario.id} uses ${step.action}, allowed only for personas ${personas.join(", ")}`);
      }
    }
  }
}
