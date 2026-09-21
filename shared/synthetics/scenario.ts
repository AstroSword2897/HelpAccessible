import { z } from "zod";

export const SYNTHETIC_PERSONAS = ["new_caregiver", "returning", "power_user"] as const;
export type SyntheticPersona = (typeof SYNTHETIC_PERSONAS)[number];

export const SYNTHETIC_SCHEDULES = ["every_15m", "hourly", "nightly", "on_deploy"] as const;
export type SyntheticSchedule = (typeof SYNTHETIC_SCHEDULES)[number];

export const SYNTHETIC_SEVERITIES = ["critical", "major", "exploratory"] as const;

const DENIED_ACTIONS = [
  "sos",
  "crisis",
  "delete_account",
  "therapist_invite",
] as const;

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
  args: z.record(z.unknown()).optional(),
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
  }
}
