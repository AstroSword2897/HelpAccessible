/**
 * ADP-2 bidirectional check (docs/verification/ADP-bidirectional-analysis.md): through the real engine, the help level
 * fades with calm Talk use and rises again with distress, and calm breaks settle it. Production flags (all off).
 */
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "./storage";
import { applyAdaptiveEvent, getAdaptiveReadModel } from "./adaptiveEngine";
import { ADAPTIVE_EVENT_SCHEMA_VERSION } from "@shared/adaptive/constants";
import type { AdaptiveEventEnvelope } from "@shared/adaptive/events";
import type { DerivedUiContract } from "@shared/adaptive/uiContract";
import { supportLevelUi } from "@shared/adaptive/supportLevelUi";

const FLAGS = ["INSTRUCTIONAL_AUTO_LANDSCAPE", "INSTRUCTIONAL_AUTO_PROGRESSION", "INSTRUCTIONAL_PILOT_HALT", "INSTRUCTIONAL_SAFETY_CRITICAL_HALT"];
type Step = Pick<AdaptiveEventEnvelope, "eventType" | "payload">;
const TAP: Step = { eventType: "COMMUNICATION_SUCCEEDED", payload: { modality: "aac" } };
// A distress tile on the tablet (adaptiveSignal "distress").
const DISTRESS: Step = { eventType: "SENSORY_OVERLOAD_DETECTED", payload: { channel: "visual", intensity: 0.7 } };
const CALM_IN: Step = { eventType: "REGULATION_ENTER_REQUESTED", payload: {} };
const CALM_OUT: Step = { eventType: "REGULATION_EXIT_REQUESTED", payload: {} };

async function child(supportLevel: 1 | 2 | 3, score: 1 | 2 | 3) {
  const storage = new MemoryStorage();
  const user = await storage.createUser({ email: `bidir-${randomUUID()}@example.test`, passwordHash: "unused", name: "Caregiver" });
  const profile = await storage.createChildProfile({
    userId: user.id, name: "Child", avatar: "default-avatar.png", theme: "calm", complexityLevel: 4 - supportLevel,
    interfaceType: "hybrid", sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
  });
  await storage.createSkillAssessment({
    childId: profile.id, supportLevel, recommendedComplexity: 4 - supportLevel,
    domainScores: { communication: score, social: score, adaptive: score, play: score },
  });
  const help = (contract: DerivedUiContract) =>
    supportLevelUi(supportLevel, { ...contract, ...contract.metrics }).level;
  const send = async (step: Step, times = 1) => {
    let contract: DerivedUiContract | undefined;
    for (let i = 0; i < times; i++) {
      const envelope = { ...step, eventId: `bidir-${randomUUID()}`, childId: profile.id, schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION, origin: "ui" } as AdaptiveEventEnvelope;
      contract = (await applyAdaptiveEvent(storage, envelope)).audit.uiContract;
    }
    return help(contract!);
  };
  const baseline = help((await getAdaptiveReadModel(storage, profile.id)).uiContract);
  return { baseline, send };
}

describe("ADP-2 the help level moves both ways through the real engine", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("level 2: calm Talk fades help, distress brings it back, a calm break fades it again", async () => {
    for (const flag of FLAGS) vi.stubEnv(flag, "false");
    const c = await child(2, 2);
    expect(c.baseline).toBe(2);
    expect(await c.send(TAP, 2)).toBe(2);
    expect(await c.send(TAP)).toBe(1);
    expect(await c.send(DISTRESS)).toBe(2);
    // Entering a calm break already settles it (regulation +0.05, transition readiness +0.08).
    expect(await c.send(CALM_IN)).toBe(1);
    expect(await c.send(CALM_OUT)).toBe(1);
  });

  it("level 1: repeated distress raises help, and calm breaks with Talk lower it again", async () => {
    for (const flag of FLAGS) vi.stubEnv(flag, "false");
    const c = await child(1, 3);
    expect(c.baseline).toBe(1);
    // With production flags, help rises when the minimal screen starts (regulationStability < 0.2).
    expect(await c.send(DISTRESS, 5)).toBe(1);
    expect(await c.send(DISTRESS)).toBe(2);
    let level = await c.send(CALM_IN);
    level = await c.send(CALM_OUT);
    let taps = 0;
    while (level !== 1 && taps < 20) {
      level = await c.send(TAP);
      taps += 1;
    }
    expect(level).toBe(1);
  });
});
