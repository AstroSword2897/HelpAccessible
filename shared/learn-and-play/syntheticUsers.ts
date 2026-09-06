import type { SyntheticPersona } from "../synthetics/scenario";
import { isSyntheticEmail } from "../synthetics/email";
import type { ActivityOption } from "./activityDefinition";
import type { LapThemeId } from "./themeRegistry";

export type SyntheticUaClass = "ios_tablet" | "android_tablet" | "desktop" | "other";

export type SyntheticRumPayload = {
  rumSessionId: string;
  themeId: LapThemeId;
  visualVariant: "illustrated" | "css_fallback";
  uaClass: SyntheticUaClass;
  viewport: string;
  dpr: number;
  trafficType: "synthetic";
  interactiveStatus: "ok" | "timeout";
  fpsStatus: "ok" | "abandoned" | "unavailable";
  interactiveMs?: number;
  fps?: number;
};

/**
 * Playtime synthetic households. They act like caregivers and kids — think
 * time, first-tap mistakes, mid-session preference changes, tab-hide — but
 * every RUM sample is trafficType=synthetic and must never enroll STATUS.
 */

export type KidStyle = "hesitant" | "steady" | "exploratory";
export type ThemeChoice = "auto" | LapThemeId;

export type SyntheticDevice = {
  uaClass: SyntheticUaClass;
  viewport: string;
  dpr: number;
};

export type PlaytimeSyntheticScript = {
  persona: SyntheticPersona;
  publicId: string;
  kidStyle: KidStyle;
  caregiverThinkMs: number;
  initialOverride: ThemeChoice;
  /** Caregiver changes the world while a trial is already on screen. */
  midSessionOverride: ThemeChoice | null;
  /** Qualifying IA independent success, or null to skip. */
  iaWarmupLevel: 2 | null;
  activityCount: number;
  hideTab: boolean;
  wantsHint: boolean;
  device: SyntheticDevice;
};

export type KidTap = {
  optionId: string;
  label: string;
  correct: boolean;
  firstResponseLatencyMs: number;
  promptStepCount: number;
};

/** Deterministic 0..1 RNG so journeys are replayable. */
export function createRng(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function scriptForPersona(persona: SyntheticPersona, publicId: string, seed = 1): PlaytimeSyntheticScript {
  const rng = createRng(seed);
  if (persona === "new_caregiver") {
    return {
      persona,
      publicId,
      kidStyle: "hesitant",
      caregiverThinkMs: 2200 + Math.round(rng() * 2500),
      initialOverride: "auto",
      midSessionOverride: null,
      iaWarmupLevel: null,
      activityCount: 2,
      hideTab: false,
      wantsHint: true,
      device: { uaClass: "android_tablet", viewport: "800x1280", dpr: 2 },
    };
  }
  if (persona === "returning") {
    return {
      persona,
      publicId,
      kidStyle: "exploratory",
      caregiverThinkMs: 1600 + Math.round(rng() * 1800),
      initialOverride: "train_station",
      midSessionOverride: "dino_dig",
      iaWarmupLevel: null,
      activityCount: 2,
      hideTab: false,
      wantsHint: false,
      device: { uaClass: "ios_tablet", viewport: "1024x768", dpr: 2 },
    };
  }
  return {
    persona,
    publicId,
    kidStyle: "steady",
    caregiverThinkMs: 900 + Math.round(rng() * 900),
    initialOverride: "auto",
    midSessionOverride: "auto",
    iaWarmupLevel: 2,
    activityCount: 2,
    hideTab: true,
    wantsHint: false,
    device: { uaClass: "desktop", viewport: "1280x800", dpr: 1 },
  };
}

/** Kids look at the pictures. Instant taps are not human. */
export function humanLatencyMs(rng: () => number, style: KidStyle): number {
  const span: Record<KidStyle, [number, number]> = {
    hesitant: [1800, 4200],
    steady: [900, 2400],
    exploratory: [700, 2800],
  };
  const [min, max] = span[style];
  return Math.round(min + rng() * (max - min));
}

export function chooseLikeKid(
  options: Pick<ActivityOption, "id" | "label" | "correct">[],
  style: KidStyle,
  rng: () => number,
): KidTap {
  const correct = options.filter((o) => o.correct);
  const wrong = options.filter((o) => !o.correct);
  const hitRate = style === "steady" ? 0.9 : style === "hesitant" ? 0.65 : 0.4;
  const pool = rng() < hitRate && correct.length > 0 ? correct : wrong.length > 0 ? wrong : options;
  const picked = pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))]!;
  return {
    optionId: picked.id,
    label: picked.label,
    correct: picked.correct,
    firstResponseLatencyMs: humanLatencyMs(rng, style),
    promptStepCount: style === "hesitant" ? 1 : 0,
  };
}

export function buildSyntheticRum(input: {
  rumSessionId: string;
  themeId: LapThemeId;
  script: PlaytimeSyntheticScript;
  interactiveMs: number;
}): SyntheticRumPayload {
  const payload: SyntheticRumPayload = {
    rumSessionId: input.rumSessionId,
    themeId: input.themeId,
    visualVariant: "css_fallback",
    uaClass: input.script.device.uaClass,
    viewport: input.script.device.viewport,
    dpr: input.script.device.dpr,
    trafficType: "synthetic",
    interactiveStatus: input.interactiveMs >= 8000 ? "timeout" : "ok",
    fpsStatus: input.script.hideTab ? "abandoned" : "ok",
  };
  if (payload.interactiveStatus === "ok") payload.interactiveMs = input.interactiveMs;
  if (payload.fpsStatus === "ok") payload.fps = 52 + Math.round((input.script.device.dpr % 2) * 4);
  return payload;
}

export function assertSyntheticRumSafe(payload: Record<string, unknown>): void {
  if ("childId" in payload) {
    throw new Error("synthetic RUM must not include childId");
  }
  if (payload.trafficType !== "synthetic") {
    throw new Error(`synthetic RUM must be trafficType=synthetic, got ${String(payload.trafficType)}`);
  }
}

export function assertSyntheticMailbox(email: string): void {
  if (!isSyntheticEmail(email)) {
    throw new Error(`Playtime synthetic actor must use the reserved mailbox, got ${email}`);
  }
}
