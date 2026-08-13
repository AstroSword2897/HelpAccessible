/**
 * Child tablet AAC communication board — data model, defaults, and assessment-aware ordering.
 * UI maps `icons` ids to Lucide components on the client.
 */
import type { AssessmentDomainScores } from "./schema";
import {
  normalizeActiveBoardId,
  normalizeEnabledBoardIds,
} from "./communicationBoards/registry";
import type {
  CommunicationBoardSettings,
  CommunicationBoardVoiceSettings,
  CommunicationIntentKey,
  VoiceCloneTtsMode,
} from "./schema";

export type {
  CommunicationBoardSettings,
  CommunicationBoardVoiceSettings,
  CommunicationIntentKey,
  VoiceCloneTtsMode,
} from "./schema";

export const COMMUNICATION_INTENTS: CommunicationIntentKey[] = ["need", "distress", "refusal", "help"];

/** Short titles for caregiver settings UI */
export const COMMUNICATION_INTENT_TITLES: Record<CommunicationIntentKey, string> = {
  need: "Want / need",
  distress: "Distress / feel bad",
  refusal: "No / stop",
  help: "Help",
};

/** Curated preset ids (subset of Lucide icon names, kebab-case in API, PascalCase in UI map). */
export const COMMUNICATION_ICON_PRESET_IDS = [
  "heart",
  "hand",
  "alert-circle",
  "life-buoy",
  "smile",
  "frown",
  "megaphone",
  "shield-ban",
  "home",
  "utensils",
  "droplets",
  "moon",
  "sun",
  "ear",
  "eye",
  "baby",
  "paw-print",
  "music",
  "book-open",
  "message-circle-heart",
] as const;

export type CommunicationIconPresetId = (typeof COMMUNICATION_ICON_PRESET_IDS)[number];

const DEFAULT_ICON_BY_INTENT: Record<CommunicationIntentKey, CommunicationIconPresetId> = {
  need: "heart",
  distress: "alert-circle",
  refusal: "hand",
  help: "life-buoy",
};

/** Maps each intent to assessment domains used for ordering (lower domain score = more support → surfaced first). */
const INTENT_DOMAIN_KEYS: Record<CommunicationIntentKey, (keyof AssessmentDomainScores)[]> = {
  need: ["communication", "adaptive"],
  distress: ["communication", "play"],
  refusal: ["social"],
  help: ["adaptive", "physical"],
};

export const COMMUNICATION_CARD_COPY: Record<
  CommunicationIntentKey,
  {
    defaultLabel: string;
    message: string;
    details: string;
    color: string;
    shadowColor: string;
    aslPath: string;
    /** Tailwind classes for icon on colored button (contrast) */
    iconClassName: string;
  }
> = {
  need: {
    defaultLabel: "I WANT...",
    message: "I want that",
    details: "I want something",
    color: "bg-blue-500",
    shadowColor: "shadow-blue-500/35",
    aslPath: "want",
    iconClassName: "text-white",
  },
  refusal: {
    defaultLabel: "NO / STOP",
    message: "No thank you",
    details: "No or Stop",
    color: "bg-red-500",
    shadowColor: "shadow-red-500/35",
    aslPath: "stop",
    iconClassName: "text-white",
  },
  distress: {
    defaultLabel: "I FEEL BAD",
    message: "I don't feel good",
    details: "Feeling bad/distress",
    color: "bg-amber-400",
    shadowColor: "shadow-amber-500/35",
    aslPath: "sick",
    iconClassName: "text-white",
  },
  help: {
    defaultLabel: "HELP ME",
    message: "Help me please",
    details: "Need help",
    color: "bg-green-500",
    shadowColor: "shadow-green-500/35",
    aslPath: "help",
    iconClassName: "text-white",
  },
};

const ASL_BASE = "https://www.signasl.org/sign";

export function aslUrlForIntent(intent: CommunicationIntentKey): string {
  return `${ASL_BASE}/${COMMUNICATION_CARD_COPY[intent].aslPath}`;
}

function isPresetId(id: string): id is CommunicationIconPresetId {
  return (COMMUNICATION_ICON_PRESET_IDS as readonly string[]).includes(id);
}

/** Clamp labels, validate icon ids, merge defaults. */
export function normalizeCommunicationBoard(raw: unknown): CommunicationBoardSettings {
  const base: CommunicationBoardSettings = { icons: {} };
  if (raw == null || typeof raw !== "object") return base;
  const o = raw as Record<string, unknown>;
  const iconsIn = o.icons;
  if (iconsIn && typeof iconsIn === "object") {
    for (const intent of COMMUNICATION_INTENTS) {
      const v = (iconsIn as Record<string, unknown>)[intent];
      if (typeof v === "string" && isPresetId(v)) {
        base.icons[intent] = v;
      }
    }
  }
  const labelsIn = o.labels;
  if (labelsIn && typeof labelsIn === "object") {
    base.labels = {};
    for (const intent of COMMUNICATION_INTENTS) {
      const v = (labelsIn as Record<string, unknown>)[intent];
      if (typeof v === "string") {
        const t = v.trim().slice(0, 40);
        if (t.length > 0) base.labels[intent] = t;
      }
    }
    if (Object.keys(base.labels).length === 0) delete base.labels;
  }

  const voiceIn = o.voice;
  if (voiceIn && typeof voiceIn === "object") {
    const vi = voiceIn as Record<string, unknown>;
    const vv: CommunicationBoardVoiceSettings = {};
    if (typeof vi.caregiverConsentAt === "string") {
      vv.caregiverConsentAt = vi.caregiverConsentAt.trim().slice(0, 40);
    }
    if (vi.enrollmentStatus === "none" || vi.enrollmentStatus === "uploaded") {
      vv.enrollmentStatus = vi.enrollmentStatus;
    }
    if (vi.enrollmentId === null) {
      vv.enrollmentId = null;
    } else if (typeof vi.enrollmentId === "string") {
      const id = vi.enrollmentId.trim().slice(0, 128);
      if (id.length > 0) vv.enrollmentId = id;
    }
    if (typeof vi.enrollmentClipCount === "number" && Number.isFinite(vi.enrollmentClipCount)) {
      vv.enrollmentClipCount = Math.max(0, Math.min(12, Math.floor(vi.enrollmentClipCount)));
    }
    const tone = vi.defaultTone;
    if (
      tone === "neutral" ||
      tone === "happy" ||
      tone === "calm" ||
      tone === "serious" ||
      tone === "excited" ||
      tone === "whisper" ||
      tone === "warm" ||
      tone === "playful"
    ) {
      vv.defaultTone = tone;
    }
    const tm = vi.ttsMode;
    if (tm === "off" || tm === "browser" || tm === "server") {
      vv.ttsMode = tm as VoiceCloneTtsMode;
    }
    if (
      vi.finetuneStatus === "none" ||
      vi.finetuneStatus === "training" ||
      vi.finetuneStatus === "ready" ||
      vi.finetuneStatus === "failed"
    ) {
      vv.finetuneStatus = vi.finetuneStatus;
    }
    if (vi.finetuneId === null) {
      vv.finetuneId = null;
    } else if (typeof vi.finetuneId === "string") {
      const id = vi.finetuneId.trim().slice(0, 128);
      if (id.length > 0) vv.finetuneId = id;
    }
    if (vi.finetuneJobId === null) {
      vv.finetuneJobId = null;
    } else if (typeof vi.finetuneJobId === "string") {
      const id = vi.finetuneJobId.trim().slice(0, 128);
      if (id.length > 0) vv.finetuneJobId = id;
    }
    if (vi.referenceAudioUrl === null) {
      vv.referenceAudioUrl = null;
    } else if (typeof vi.referenceAudioUrl === "string") {
      vv.referenceAudioUrl = vi.referenceAudioUrl.trim().slice(0, 500);
    }
    const sp = vi.speakPhraseByIntent;
    if (sp && typeof sp === "object") {
      vv.speakPhraseByIntent = {};
      for (const intent of COMMUNICATION_INTENTS) {
        const t = (sp as Record<string, unknown>)[intent];
        if (typeof t === "string") {
          const x = t.trim().slice(0, 200);
          if (x.length > 0) (vv.speakPhraseByIntent as Record<string, string>)[intent] = x;
        }
      }
      if (Object.keys(vv.speakPhraseByIntent).length === 0) delete vv.speakPhraseByIntent;
    }
    if (Object.keys(vv).length > 0) base.voice = vv;
  }

  const enabledRaw = o.enabledBoardIds;
  if (Array.isArray(enabledRaw)) {
    base.enabledBoardIds = normalizeEnabledBoardIds(enabledRaw);
  }
  if (typeof o.activeBoardId === "string") {
    const enabled = base.enabledBoardIds ?? normalizeEnabledBoardIds(undefined);
    base.activeBoardId = normalizeActiveBoardId(o.activeBoardId, enabled);
  }

  return base;
}

/** Resolve effective icon id for an intent (saved preset or product default). */
export function resolvedIconId(
  intent: CommunicationIntentKey,
  board: CommunicationBoardSettings | null | undefined,
): CommunicationIconPresetId {
  const saved = board?.icons?.[intent];
  if (saved && isPresetId(saved)) return saved;
  return DEFAULT_ICON_BY_INTENT[intent];
}

/** Label shown on large button. */
export function resolvedLabel(intent: CommunicationIntentKey, board: CommunicationBoardSettings | null | undefined): string {
  const custom = board?.labels?.[intent]?.trim();
  if (custom) return custom;
  return COMMUNICATION_CARD_COPY[intent].defaultLabel;
}

/** Text spoken when the child uses “Speak” (browser TTS or future neural TTS). */
export function resolvedSpeakPhrase(
  intent: CommunicationIntentKey,
  board: CommunicationBoardSettings | null | undefined,
): string {
  const custom = board?.voice?.speakPhraseByIntent?.[intent]?.trim();
  if (custom) return custom;
  return COMMUNICATION_CARD_COPY[intent].message;
}

/**
 * Order intents for the 2×2 grid: when assessment exists, intents linked to lower-scoring domains come first
 * (more practice visibility for areas that need support). Tie-break: default order.
 */
export function orderIntentsForAssessment(
  domainScores: AssessmentDomainScores | null | undefined,
): CommunicationIntentKey[] {
  const base = [...COMMUNICATION_INTENTS];
  if (!domainScores) return base;

  const rank = (intent: CommunicationIntentKey): number => {
    const keys = INTENT_DOMAIN_KEYS[intent];
    let sum = 0;
    let n = 0;
    for (const k of keys) {
      const v = domainScores[k];
      if (typeof v === "number") {
        sum += v;
        n += 1;
      }
    }
    if (n === 0) return 2;
    return sum / n;
  };

  return [...base].sort((a, b) => rank(a) - rank(b));
}

export function assessmentFocusSummary(
  domainScores: AssessmentDomainScores | null | undefined,
): string | null {
  if (!domainScores) return null;
  const entries = (
    [
      ["communication", domainScores.communication],
      ["social", domainScores.social],
      ["adaptive", domainScores.adaptive],
      ["play", domainScores.play],
      ["physical", domainScores.physical ?? 2],
      ["advanced", domainScores.advanced ?? 2],
    ] as const
  ).filter(([, v]) => typeof v === "number");
  if (entries.length === 0) return null;
  const sorted = [...entries].sort((a, b) => a[1] - b[1]);
  const lowest = sorted[0];
  if (!lowest) return null;
  const label =
    lowest[0] === "communication"
      ? "communication"
      : lowest[0] === "social"
        ? "social"
        : lowest[0] === "adaptive"
          ? "adaptive / self-help"
          : lowest[0] === "play"
            ? "play"
            : lowest[0] === "physical"
              ? "physical / sensory-motor"
              : "advanced skills";
  return `Assessment suggests extra support in ${label} (buttons ordered to match).`;
}
