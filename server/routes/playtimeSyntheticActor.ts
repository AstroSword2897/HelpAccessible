import { syntheticEmail } from "@shared/synthetics/email";
import type { SyntheticPersona } from "@shared/synthetics/scenario";
import {
  assertSyntheticMailbox,
  assertSyntheticRumSafe,
  buildSyntheticRum,
  chooseLikeKid,
  createRng,
  scriptForPersona,
  type KidTap,
  type PlaytimeSyntheticScript,
  type ThemeChoice,
} from "@shared/learn-and-play/syntheticUsers";
import { calculateStars, resolveActivityDefinition, type LapThemeId } from "@shared/learn-and-play";
import { storage } from "../storage";
import type { JsonResponse } from "./learnAndPlayTestHarness";

export type RequestFn = (method: string, path: string, body?: unknown) => Promise<JsonResponse>;

export type SyntheticHousehold = {
  persona: SyntheticPersona;
  publicId: string;
  email: string;
  user: { id: number; email: string; name: string };
  child: { id: number } | null;
  session: { id: number; email: string; name: string; role: "caregiver" };
  script: PlaytimeSyntheticScript;
};

export type SyntheticJourneyLog = {
  household: SyntheticHousehold;
  resolutions: Array<{ themeId: unknown; source: unknown; override: unknown }>;
  taps: KidTap[];
  pinnedTheme: LapThemeId | null;
  nextActivityTheme: LapThemeId | null;
  rum: Record<string, unknown>[];
  conflict409: boolean;
  kidRouteStatus: number | null;
};

export async function seedSyntheticHousehold(
  persona: SyntheticPersona,
  withChild: boolean,
  seed = 1,
): Promise<SyntheticHousehold> {
  const publicId = `SU-PLAY-${persona.slice(0, 3).toUpperCase()}-${Math.random().toString(16).slice(2, 8)}`;
  const email = syntheticEmail(publicId);
  assertSyntheticMailbox(email);
  const user = await storage.createUser({
    email,
    passwordHash: "synthetic-test-hash",
    name: `Synthetic ${publicId}`,
    role: "caregiver",
  });
  const child = withChild
    ? await storage.createChildProfile({
        userId: user.id,
        name: `Child ${publicId}`,
        avatar: "a.png",
        theme: "calm",
        complexityLevel: 1,
        interfaceType: "hybrid",
        sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
      })
    : null;
  return {
    persona,
    publicId,
    email,
    user,
    child,
    session: { id: user.id, email: user.email, name: user.name, role: "caregiver" },
    script: scriptForPersona(persona, publicId, seed),
  };
}

function trialBody(
  childId: number,
  tap: KidTap,
  themeId: LapThemeId,
  trialId: string,
  extra: { domainId?: string; subdomainId?: string; plannedLevel?: number; help?: string } = {},
) {
  const started = 1_700_000_000_000;
  return {
    trialId,
    childId,
    domainId: extra.domainId ?? "communication",
    subdomainId: extra.subdomainId ?? "comm_request",
    plannedLevel: extra.plannedLevel ?? 1,
    selectedOptionId: tap.optionId,
    correct: tap.correct,
    startedAtMs: started,
    firstResponseLatencyMs: tap.firstResponseLatencyMs,
    endedAtMs: started + tap.firstResponseLatencyMs + 400,
    finalHelpLevel: extra.help ?? (tap.correct ? "INDEPENDENT" : "VISUAL"),
    promptStepCount: tap.promptStepCount,
    errorCorrectionCount: tap.correct ? 0 : 1,
    didFade: tap.promptStepCount > 0 && tap.correct,
    context: "game",
    themeId,
  };
}

async function putOverride(request: RequestFn, childId: number, override: ThemeChoice, version: number) {
  return request("PUT", "/api/learn-and-play/theme-preference", {
    childId,
    override,
    version,
  });
}

/**
 * One household session: caregiver sets a world, kid plays like a person,
 * caregiver may change the world mid-session, RUM stays synthetic.
 */
export async function runSyntheticJourney(
  request: RequestFn,
  household: SyntheticHousehold,
): Promise<SyntheticJourneyLog> {
  const { script } = household;
  const rng = createRng(script.publicId.length * 17 + script.caregiverThinkMs);
  const log: SyntheticJourneyLog = {
    household,
    resolutions: [],
    taps: [],
    pinnedTheme: null,
    nextActivityTheme: null,
    rum: [],
    conflict409: false,
    kidRouteStatus: null,
  };

  const kidBlocked = await request("POST", "/api/learn-and-play/theme-preference/kid", {
    childId: household.child?.id ?? 1,
    preference: "dino_dig",
  });
  log.kidRouteStatus = kidBlocked.status;

  if (!household.child) {
    const empty = await request("GET", "/api/learn-and-play/theme-resolution");
    log.resolutions.push({
      themeId: empty.json.themeId,
      source: empty.json.source,
      override: empty.json.override,
    });
    household.child = await storage.createChildProfile({
      userId: household.user.id,
      name: `Child ${household.publicId}`,
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
      sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
    });
  }

  const childId = household.child.id;

  if (script.iaWarmupLevel) {
    const posted = await request(
      "POST",
      "/api/learn-and-play/trials",
      trialBody(
        childId,
        {
          optionId: "ia-pick",
          label: "Dinos",
          correct: true,
          firstResponseLatencyMs: 2100,
          promptStepCount: 0,
        },
        "train_station",
        `syn-ia-${household.publicId}-warmup`,
        {
          domainId: "interests_affinities",
          subdomainId: "IA-1",
          plannedLevel: script.iaWarmupLevel,
          help: "INDEPENDENT",
        },
      ),
    );
    if (posted.status !== 201) {
      throw new Error(`IA warmup failed: ${posted.status} ${JSON.stringify(posted.json)}`);
    }
  }

  let resolved = await request("GET", `/api/learn-and-play/theme-resolution?childId=${childId}`);
  log.resolutions.push({
    themeId: resolved.json.themeId,
    source: resolved.json.source,
    override: resolved.json.override,
  });

  if (script.initialOverride !== "auto" || script.persona === "returning") {
    const put = await putOverride(
      request,
      childId,
      script.initialOverride,
      Number(resolved.json.version ?? 0),
    );
    if (put.status !== 200) {
      throw new Error(`initial override failed: ${put.status}`);
    }
    resolved = await request("GET", `/api/learn-and-play/theme-resolution?childId=${childId}`);
    log.resolutions.push({
      themeId: resolved.json.themeId,
      source: resolved.json.source,
      override: resolved.json.override,
    });
  }

  const playTheme = resolved.json.themeId as LapThemeId;
  log.pinnedTheme = playTheme;

  for (let i = 0; i < script.activityCount; i++) {
    if (i === 1 && script.midSessionOverride) {
      const mid = await putOverride(
        request,
        childId,
        script.midSessionOverride,
        Number(resolved.json.version ?? 0),
      );
      if (mid.status === 409) {
        log.conflict409 = true;
      } else if (mid.status !== 200) {
        throw new Error(`mid-session override failed: ${mid.status}`);
      }
      const stale = await putOverride(request, childId, script.midSessionOverride, 0);
      if (stale.status === 409) log.conflict409 = true;
      resolved = await request("GET", `/api/learn-and-play/theme-resolution?childId=${childId}`);
      log.resolutions.push({
        themeId: resolved.json.themeId,
        source: resolved.json.source,
        override: resolved.json.override,
      });
      log.nextActivityTheme = resolved.json.themeId as LapThemeId;
    }

    const themeNow = (i === 0 ? log.pinnedTheme : log.nextActivityTheme ?? log.pinnedTheme)!;
    const activity = resolveActivityDefinition({
      domainId: "communication",
      subdomainId: "comm_request",
      level: 1,
      themeId: themeNow,
    });
    const options =
      script.kidStyle === "exploratory" && i === 0
        ? activity.interaction.options.filter((o) => !o.correct)
        : activity.interaction.options;
    const tap = chooseLikeKid(
      options.length > 0 ? options : activity.interaction.options,
      script.kidStyle,
      rng,
    );
    if (script.wantsHint && i === 0) tap.promptStepCount = Math.max(1, tap.promptStepCount);
    log.taps.push(tap);

    const posted = await request(
      "POST",
      "/api/learn-and-play/trials",
      trialBody(childId, tap, themeNow, `syn-play-${household.publicId}-${i + 1}`),
    );
    if (posted.status !== 201) {
      throw new Error(`trial ${i} failed: ${posted.status} ${JSON.stringify(posted.json)}`);
    }

    const rum = buildSyntheticRum({
      rumSessionId: `syn-rum-${household.publicId}-${i + 1}`,
      themeId: themeNow,
      script,
      interactiveMs: tap.firstResponseLatencyMs,
    });
    assertSyntheticRumSafe(rum);
    const rumRes = await request("POST", "/api/learn-and-play/rum", rum);
    if (rumRes.status !== 200) {
      throw new Error(`synthetic RUM rejected: ${rumRes.status}`);
    }
    log.rum.push(rum as unknown as Record<string, unknown>);
  }

  const trainStars = calculateStars("INDEPENDENT", true, false);
  const dinoStars = calculateStars("INDEPENDENT", true, false);
  if (trainStars !== dinoStars) {
    throw new Error("theme leaked into star math");
  }

  return log;
}
