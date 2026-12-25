/**
 * AUX-91 F-1a: the cutover oracle for "adaptive behaviour unchanged from the child's perspective".
 *
 * Replays a fixed corpus of adaptive event sequences through the monolith engine, making the same
 * calls as POST /api/adaptive/event (`applyAdaptiveEvent`, which responds with `audit.uiContract`) and
 * GET /api/adaptive/state (`getAdaptiveReadModel`). Every uiContract the child would receive is
 * compared with the committed golden, `__golden__/adaptive-ui-contract.golden.json`. A
 * personalization-service path must reproduce that file exactly.
 *
 * The golden changes only on purpose. To regenerate it after an intended behaviour change, run
 *   UPDATE_ADAPTIVE_GOLDEN=1 npx vitest run server/adaptiveEngine.golden.test.ts
 * and review the diff.
 */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "./storage";
import { applyAdaptiveEvent, getAdaptiveReadModel, reconcileAdaptiveBaseline } from "./adaptiveEngine";
import { ADAPTIVE_EVENT_SCHEMA_VERSION } from "@shared/adaptive/constants";
import { ADAPTIVE_LANDSCAPES } from "@shared/adaptive/landscapes";
import type { AdaptiveEventEnvelope } from "@shared/adaptive/events";
import type { DerivedUiContract } from "@shared/adaptive/uiContract";

const GOLDEN_PATH = path.resolve(__dirname, "__golden__/adaptive-ui-contract.golden.json");
const UPDATE_GOLDEN = process.env.UPDATE_ADAPTIVE_GOLDEN === "1";

type EventStep = { [K in AdaptiveEventEnvelope["eventType"]]: {
  eventType: K;
  payload: Extract<AdaptiveEventEnvelope, { eventType: K }>["payload"];
} }[AdaptiveEventEnvelope["eventType"]];
/** A caregiver profile change followed by the BASELINE_RECONCILED event the route sends after it. */
type ReconcileStep = { reconcileAfter: { complexityLevel: number } };
type Step = EventStep | ReconcileStep;

type Profile = {
  complexityLevel: number;
  sensoryPreferences: { sound: boolean; vibration: boolean; visualFeedback: boolean };
  assessment?: {
    supportLevel: number;
    recommendedComplexity: number;
    domainScores: Record<"communication" | "social" | "adaptive" | "play", number>;
  };
};

/** The four instructional-safety flags, read from the environment on every request. */
const FLAG_ENV = [
  "INSTRUCTIONAL_AUTO_LANDSCAPE",
  "INSTRUCTIONAL_AUTO_PROGRESSION",
  "INSTRUCTIONAL_PILOT_HALT",
  "INSTRUCTIONAL_SAFETY_CRITICAL_HALT",
] as const;
type Config = { flagsOn: Array<(typeof FLAG_ENV)[number]>; learnerOptIn: boolean };

const PROFILES = {
  typical: {
    complexityLevel: 2,
    sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
    assessment: {
      supportLevel: 2,
      recommendedComplexity: 2,
      domainScores: { communication: 2, social: 2, adaptive: 2, play: 2 },
    },
  },
  highSupport: {
    complexityLevel: 1,
    sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
    assessment: {
      supportLevel: 3,
      recommendedComplexity: 1,
      // ADP-2 (2026-12-21): 1 = "Limited / rarely", which is what support level 3 comes from. This profile had 3s,
      // written when the baseline read scores the other way round.
      domainScores: { communication: 1, social: 1, adaptive: 1, play: 1 },
    },
  },
  quietSensoryNoAssessment: {
    complexityLevel: 3,
    sensoryPreferences: { sound: false, vibration: false, visualFeedback: true },
  },
} satisfies Record<string, Profile>;

const CONFIGS = {
  production: { flagsOn: [], learnerOptIn: false },
  pilot: { flagsOn: ["INSTRUCTIONAL_AUTO_LANDSCAPE"], learnerOptIn: true },
  safetyCriticalHalt: { flagsOn: ["INSTRUCTIONAL_SAFETY_CRITICAL_HALT"], learnerOptIn: false },
  pilotHalt: { flagsOn: ["INSTRUCTIONAL_AUTO_LANDSCAPE", "INSTRUCTIONAL_PILOT_HALT"], learnerOptIn: true },
} satisfies Record<string, Config>;

const SEQUENCES = {
  session: [
    { eventType: "SESSION_STARTED", payload: {} },
    { eventType: "PROMPT_STARTED", payload: { promptKind: "lesson" } },
    { eventType: "PROMPT_COMPLETED", payload: { correct: true, responseTimeMs: 2400 } },
    { eventType: "GAME_STARTED", payload: {} },
    { eventType: "GAME_COMPLETED", payload: { correct: false, responseTimeMs: 5100 } },
    { eventType: "MODE_SWITCH_REQUESTED", payload: { mode: "games" } },
    { eventType: "COMMUNICATION_SUCCEEDED", payload: { modality: "aac" } },
    { eventType: "VOICE_PLAYBACK_REQUESTED", payload: { provider: "server" } },
    { eventType: "STOP_REQUESTED", payload: { source: "talk" } },
  ],
  overload: [
    { eventType: "SENSORY_OVERLOAD_DETECTED", payload: { channel: "sound", intensity: 0.95 } },
    { eventType: "BREAK_REQUESTED", payload: { source: "play" } },
    { eventType: "REGULATION_ENTER_REQUESTED", payload: {} },
    { eventType: "REGULATION_EXIT_REQUESTED", payload: {} },
    {
      eventType: "STABILITY_SIGNAL_RECORDED",
      payload: { regulationStability: 0.7, transitionReadiness: 0.7, interactionTolerance: 0.7 },
    },
  ],
  regulationDip: [
    { eventType: "STABILITY_SIGNAL_RECORDED", payload: { regulationStability: 0.1 } },
    { eventType: "STABILITY_SIGNAL_RECORDED", payload: { regulationStability: 0.3 } },
    { eventType: "STABILITY_SIGNAL_RECORDED", payload: { regulationStability: 0.6, transitionReadiness: 0.3 } },
    { eventType: "MODE_SWITCH_REQUESTED", payload: { mode: "prompts" } },
    { eventType: "MODE_SWITCH_REQUESTED", payload: { mode: "communicate" } },
    { eventType: "REGULATION_EXIT_REQUESTED", payload: {} },
  ],
  // 14 incorrect answers take communicationAccess from 0.333 to below the 0.2 STRUCTURED_AAC
  // threshold; the stability signal then lifts regulation back above the overload threshold.
  promptStruggle: [
    ...Array.from({ length: 14 }, (_, i) => ({
      eventType: "PROMPT_COMPLETED" as const,
      payload: { correct: false, responseTimeMs: 3000 + i * 250 },
    })),
    { eventType: "STABILITY_SIGNAL_RECORDED", payload: { regulationStability: 0.6, transitionReadiness: 0.6 } },
    { eventType: "COMMUNICATION_SUCCEEDED", payload: { modality: "voice" } },
  ],
  reconcile: [
    { eventType: "PROMPT_STARTED", payload: { promptKind: "assessment" } },
    { reconcileAfter: { complexityLevel: 3 } },
    { eventType: "GAME_STARTED", payload: {} },
  ],
  // Either side of the 0.85 sensory-critical threshold. The stability signals keep regulation
  // above its own overload threshold, so only the sensory channel decides the layout.
  visualThresholds: [
    { eventType: "SENSORY_OVERLOAD_DETECTED", payload: { channel: "haptic", intensity: 1 } },
    { eventType: "STABILITY_SIGNAL_RECORDED", payload: { regulationStability: 0.7 } },
    { eventType: "SENSORY_OVERLOAD_DETECTED", payload: { channel: "visual", intensity: 0.84 } },
    { eventType: "STABILITY_SIGNAL_RECORDED", payload: { regulationStability: 0.7 } },
    { eventType: "SENSORY_OVERLOAD_DETECTED", payload: { channel: "visual", intensity: 0.85 } },
  ],
  soundThresholds: [
    { eventType: "SENSORY_OVERLOAD_DETECTED", payload: { channel: "sound", intensity: 0.84 } },
    { eventType: "STABILITY_SIGNAL_RECORDED", payload: { regulationStability: 0.7 } },
    { eventType: "SENSORY_OVERLOAD_DETECTED", payload: { channel: "sound", intensity: 0.85 } },
  ],
} satisfies Record<string, Step[]>;

type CaseSpec = {
  profile: keyof typeof PROFILES;
  config: keyof typeof CONFIGS;
  sequence: keyof typeof SEQUENCES;
};

const CORPUS: CaseSpec[] = [
  ...(["production", "pilot"] as const).flatMap((config) => [
    ...(["session", "overload", "regulationDip", "reconcile"] as const).map(
      (sequence): CaseSpec => ({ profile: "typical", config, sequence }),
    ),
    ...(["session", "promptStruggle"] as const).map(
      (sequence): CaseSpec => ({ profile: "highSupport", config, sequence }),
    ),
    { profile: "quietSensoryNoAssessment", config, sequence: "session" } satisfies CaseSpec,
  ]),
  { profile: "typical", config: "production", sequence: "visualThresholds" },
  { profile: "typical", config: "production", sequence: "soundThresholds" },
  { profile: "typical", config: "safetyCriticalHalt", sequence: "overload" },
  { profile: "typical", config: "pilotHalt", sequence: "overload" },
];

const caseName = (c: CaseSpec) => `${c.profile}/${c.config}/${c.sequence}`;

type GoldenStep = { after: string; uiContract: Omit<DerivedUiContract, "childId"> };
type Golden = Record<string, GoldenStep[]>;

/** One step per line, so a behaviour change shows up as the changed steps in the diff. */
function formatGolden(golden: Golden): string {
  const cases = Object.entries(golden).map(
    ([name, steps]) => `  ${JSON.stringify(name)}: [\n${steps.map((s) => `    ${JSON.stringify(s)}`).join(",\n")}\n  ]`,
  );
  return `{\n${cases.join(",\n")}\n}\n`;
}

function stubFlags(config: Config) {
  for (const name of FLAG_ENV) vi.stubEnv(name, config.flagsOn.includes(name) ? "true" : "false");
}

async function createChild(profile: Profile, config: Config) {
  const storage = new MemoryStorage();
  const user = await storage.createUser({
    email: `golden-${randomUUID()}@example.test`,
    passwordHash: "unused",
    name: "Golden Caregiver",
  });
  const child = await storage.createChildProfile({
    userId: user.id,
    name: "Golden Child",
    avatar: "default-avatar.png",
    theme: "calm",
    complexityLevel: profile.complexityLevel,
    interfaceType: "hybrid",
    sensoryPreferences: profile.sensoryPreferences,
    instructionalPilotOptIn: config.learnerOptIn,
  });
  if (profile.assessment) {
    await storage.createSkillAssessment({ childId: child.id, ...profile.assessment });
  }
  return { storage, childId: child.id };
}

/** Runs one case; at each step the GET read model must show the child the same contract as the POST. */
async function runCase(spec: CaseSpec): Promise<{ steps: GoldenStep[]; contracts: DerivedUiContract[] }> {
  const config = CONFIGS[spec.config];
  stubFlags(config);
  const { storage, childId } = await createChild(PROFILES[spec.profile], config);
  const contracts: DerivedUiContract[] = [];
  const steps: GoldenStep[] = [];
  const record = (after: string, uiContract: DerivedUiContract) => {
    expect(uiContract.childId).toBe(childId);
    const { childId: _childId, ...rest } = uiContract;
    contracts.push(uiContract);
    steps.push({ after, uiContract: rest });
  };

  record("BASELINE", (await getAdaptiveReadModel(storage, childId)).uiContract);

  for (const step of SEQUENCES[spec.sequence] as Step[]) {
    let posted: DerivedUiContract;
    let label: string;
    if ("reconcileAfter" in step) {
      await storage.updateChildProfile(childId, step.reconcileAfter);
      posted = (await reconcileAdaptiveBaseline(storage, childId, "caregiver")).audit.uiContract;
      label = "BASELINE_RECONCILED";
    } else {
      const envelope = {
        ...step,
        eventId: `golden-${randomUUID()}`,
        childId,
        schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
        origin: "ui",
      } as AdaptiveEventEnvelope;
      posted = (await applyAdaptiveEvent(storage, envelope)).audit.uiContract;
      label = step.eventType;
    }
    const refreshed = (await getAdaptiveReadModel(storage, childId)).uiContract;
    expect(refreshed, `${caseName(spec)} after ${label}: GET differs from POST`).toEqual(posted);
    record(label, posted);
  }
  return { steps, contracts };
}

/**
 * Strategy registry rows carry review-due dates that `evaluate` compares with the clock. No
 * registry decision reaches the contract today, so the date doesn't change this golden (checked
 * with a clock past 2027-08-15), but the oracle runs at a fixed instant so it stays reproducible
 * if one ever does. Only Date is faked; storage promises run normally.
 */
const GOLDEN_CLOCK = new Date("2026-10-01T00:00:00.000Z");

describe("adaptive uiContract golden (AUX-91 cutover oracle)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(GOLDEN_CLOCK);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("reproduces every uiContract in the committed golden", async () => {
    const actual: Golden = {};
    const allContracts: DerivedUiContract[] = [];
    for (const spec of CORPUS) {
      const { steps, contracts } = await runCase(spec);
      actual[caseName(spec)] = steps;
      allContracts.push(...contracts);
    }

    // The corpus must keep covering every value the engine can show a child today, so the oracle
    // can't silently shrink to the default layout. Today only the safety allowlist, the choice
    // floor and learner requests apply on their own: every registry strategy is "emerging"
    // evidence with requiresHumanReview, and the engine never passes reviewQueueApproved. So
    // CALM_REGULATION, STRUCTURED_AAC, FOCUSED_LEARNING, single focus and transition gating are
    // evaluated and logged as decisions but never reach the contract. A change that lets one
    // through fails here as well as in the golden.
    const valuesOf = <K extends keyof DerivedUiContract>(key: K) => new Set(allContracts.map((c) => c[key]));
    const reachableLandscapes = Object.keys(ADAPTIVE_LANDSCAPES).filter(
      (id) => id === "ADAPTIVE_DEFAULT" || id === "MINIMAL_OVERLOAD",
    );
    expect(valuesOf("landscape")).toEqual(new Set(reachableLandscapes));
    expect(valuesOf("singleFocus")).toEqual(new Set([false]));
    expect(valuesOf("transitionGate")).toEqual(new Set([false]));
    expect(valuesOf("sensoryIntensity")).toEqual(new Set(["low", "medium"]));
    expect(valuesOf("audioEnabled")).toEqual(new Set([true, false]));
    expect(valuesOf("maxSimultaneousChoices").size).toBeGreaterThan(1);

    if (UPDATE_GOLDEN) {
      fs.mkdirSync(path.dirname(GOLDEN_PATH), { recursive: true });
      fs.writeFileSync(GOLDEN_PATH, formatGolden(actual));
    }
    const golden = JSON.parse(fs.readFileSync(GOLDEN_PATH, "utf8")) as Golden;
    expect(Object.keys(actual)).toEqual(Object.keys(golden));
    for (const name of Object.keys(golden)) {
      expect(actual[name], name).toEqual(golden[name]);
    }
  });
});
