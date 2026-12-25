import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { AnimatePresence } from "framer-motion";
import { Gamepad2, MessageSquare, ArrowLeft } from "lucide-react";
import { useCreateSessionLog } from "@/hooks/use-session-logs";
import { useChildProfile, useUpdateChildProfile } from "@/hooks/use-child-profile";
import { usePrompts } from "@/hooks/use-prompts";
import { useChildModeStatus } from "@/hooks/use-child-mode";
import { useSkillAssessment } from "@/hooks/use-skill-assessment";
import { useActiveChild } from "@/hooks/use-active-child";
import { useToast } from "@/hooks/use-toast";
import { useAdaptiveUiContract, useApplyAdaptiveEvent } from "@/hooks/use-adaptive-state";
import { createSuccessCoalescer, type SuccessCoalescer } from "@/lib/adaptiveSuccessCoalescer";
import { useTabletEvents } from "@/hooks/use-tablet-events";
import { resolveActiveBoard, useAacBoards } from "@/hooks/use-aac-boards";
import { AAC_CATALOG_VERSION } from "@shared/aac-service";
import { useChildSafetySignal } from "@/hooks/use-child-safety-signal";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { AvatarPicker } from "@/components/child/AvatarPicker";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import {
  normalizeCommunicationBoard,
} from "@shared/communicationBoard";
import {
  getAacBoard,
  normalizeActiveBoardId,
  normalizeEnabledBoardIds,
  DEFAULT_ENABLED_BOARD_IDS,
  type AacHotspot,
} from "@shared/communicationBoards";
import { fallbackToBrowserSpeech, speakCommunicationPhrase, warmVoiceService } from "@/lib/voiceTts";
import { activeBoardStorageKey } from "./tablet/constants";
import { TabButton } from "./tablet/TabButton";
import { handleCrisisPress, type CrisisSignalState } from "@/lib/crisisSignalGuard";
import { TabletLiveRegion } from "./tablet/TabletLiveRegion";
import { PinExitModal } from "./tablet/PinExitModal";
import { ScreenTimeLockedScreen } from "./tablet/ScreenTimeLockedScreen";
import { useParentalControls } from "@/hooks/use-parental-controls";
import { useEnterChildMode, useExitChildMode } from "@/hooks/use-child-mode";
import { useScreenTimeStatus, useScreenTimeTick } from "@/hooks/use-screen-time";
import { TalkModePanel } from "./tablet/TalkModePanel";
import { QuietTimeScreen } from "./tablet/QuietTimeScreen";
import { useTalkTapGap } from "./tablet/useTalkTapGap";
import { skipsTapGap } from "./tablet/talkTapGap";
import { appendSpelledLetter, appendSpelledSpace } from "@/lib/spelledMessage";
import { isCrisisTile } from "@/components/child/BoardTileGrid";
import { ProfileLoadNotice } from "./tablet/ProfileLoadNotice";
import type { TalkSupportWord } from "@shared/communicationBoards/talkSupportWords";
import { MyWorldPanel } from "./tablet/MyWorldPanel";
import type { PromptFeedback, TabletMode } from "./tablet/types";
import { DEFAULT_INSTRUCTIONAL_SUPPORT } from "@shared/instructional-safety/instructionalSupport";
import { baselineSupportLevel, supportLevelUi } from "@shared/adaptive/supportLevelUi";
import {
  latencyActionIfSlower,
  latencySupportCandidate,
  learnLadderCandidate,
  type LearnLadderStep,
} from "@shared/instructional-safety/learnLadder";
import type { LearnerSupportAction } from "@shared/instructional-safety/learnerSupportActions";
import { DOMAINS, type DomainId } from "@shared/learn-and-play";
import { ADAPTIVE_EVENT_SCHEMA_VERSION } from "@shared/adaptive/constants";
import {
  DEFAULT_FAST_SUPPORT_TRAY,
  type DefaultSupportResponseId,
  type NeutralStopOption,
} from "@shared/learn-and-play/play-comm";
import { NeutralStopOptions } from "@/components/learn-and-play/play-comm/NeutralStopOptions";
import { TalkSupportRow } from "./tablet/TalkSupportRow";
import "@/components/learn-and-play/learn-and-play.css";
import { isLearnAndPlayUiEnabled } from "@/lib/learn-and-play/featureFlag";
import { dispatchFastSupport } from "@/lib/learn-and-play/play-comm/dispatchFastSupport";
import { flushDraftSave } from "@/lib/learn-and-play/play-comm/draftStore";
import { getOrCreateLapSessionId } from "@/lib/learn-and-play/play-comm/sessionId";
import {
  applyStopRequested,
  resolveNeutralStopOption,
  type TabletInteractionState,
} from "@/lib/learn-and-play/play-comm/stopWorkflow";

function initialTabletModeFromSearch(search: string): TabletMode {
  const mode = new URLSearchParams(search).get("mode");
  // Legacy aliases: Learn and Play were separate tabs before they merged.
  if (mode === "world" || mode === "games" || mode === "play") return "world";
  if (mode === "prompts" || mode === "learn") return "world";
  if (mode === "communicate" || mode === "talk") return "communicate";
  return "communicate";
}

function modeQueryForTabletMode(mode: TabletMode): string {
  if (mode === "world") return "world";
  return "talk";
}

/**
 * The shared adaptive contract has no `world` mode (`adaptiveModeSchema` is
 * `communicate | prompts | games`), so map before emitting MODE_SWITCH_REQUESTED
 * or tablet events. My World lands on the galaxy, so it reports as `games`.
 */
function adaptiveModeForTabletMode(mode: TabletMode): "communicate" | "games" {
  return mode === "world" ? "games" : "communicate";
}

function medianMs(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2 : (sorted[mid] ?? 0);
}

const PENDING_MODE_SWITCH_TTL_MS = 3000;
/** Per-tile lockout so the same AAC button cannot be mashed (letters included; V1-6 adds the shared gap on top). */
const BOARD_TAP_COOLDOWN_MS = 500;

export default function ChildTablet() {
  const reduceMotion = usePrefersReducedMotion();
  const search = useSearch();
  const [, setLocation] = useLocation();
  const [liveMessage, setLiveMessage] = useState("");
  const [activeMode, setActiveMode] = useState<TabletMode>(() => initialTabletModeFromSearch(search));
  const [pendingModeSwitch, setPendingModeSwitch] = useState<TabletMode | null>(null);
  const [lessonIndex, setLessonIndex] = useState(0);
  const [lessonFeedback, setLessonFeedback] = useState<PromptFeedback | null>(null);
  const [lessonStartedAt, setLessonStartedAt] = useState<number | null>(null);
  const [lessonActive, setLessonActive] = useState(false);
  const [interactionState, setInteractionState] = useState<TabletInteractionState>("active");
  const [showNeutralStop, setShowNeutralStop] = useState(false);
  const [supportOverlayOpen, setSupportOverlayOpen] = useState(false);
  const [quietScreenOpen, setQuietScreenOpen] = useState(false);
  // V1-6: one 2.5 s gap across board tiles and support words (never letters or the crisis tile).
  const { gapActive: tapGapActive, acceptPress: acceptTapGapPress, acceptExemptPress } = useTalkTapGap();
  /** V1-6 gap, except Help and Stop (V1-16), which have their own repeat guard instead. */
  const acceptGatedPress = (id: string) => (skipsTapGap(id) ? acceptExemptPress(id) : acceptTapGapPress());
  const [activeBoardId, setActiveBoardId] = useState(DEFAULT_ENABLED_BOARD_IDS[0] ?? "daily-activities");
  const [boardPageIndex, setBoardPageIndex] = useState(0);
  const [messageBuffer, setMessageBuffer] = useState("");
  const { activeChildId } = useActiveChild();
  const { mutateAsync: logSession, isPending: isLogging } = useCreateSessionLog();
  const {
    data: profile,
    isLoading: profileLoading,
    isError: profileLoadFailed,
    isFetching: profileRefetching,
    refetch: refetchProfile,
  } = useChildProfile(activeChildId);
  const { mutateAsync: updateChildProfile, isPending: isUpdatingProfile } = useUpdateChildProfile();
  const { data: assessment } = useSkillAssessment(activeChildId);
  const { data: prompts = [] } = usePrompts();
  const { toast } = useToast();
  const serverFallbackNotified = useRef(false);
  const crisisSignalState = useRef<CrisisSignalState>({ inFlight: false, lastConfirmedAtMs: null });
  /** boardId:tileId → last accepted tap time (ms). */
  const lastBoardTapByTileMs = useRef(new Map<string, number>());
  const pendingModeSwitchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const childModeActive = useChildModeStatus().data?.active === true;
  const [pronunciationReview, setPronunciationReview] = useState<{
    displayText: string;
    g2pTokens: string[];
  } | null>(null);
  const responseTimesMs = useRef<number[]>([]);
  const childId = profile?.id ?? activeChildId ?? null;
  const tabletEvents = useTabletEvents(childId);
  const { data: parentalControls, isLoading: parentalControlsLoading } = useParentalControls();
  const [showExitPin, setShowExitPin] = useState(false);
  const { mutate: enterChildMode } = useEnterChildMode();
  const { mutateAsync: exitChildMode } = useExitChildMode();
  const hasEnteredChildModeRef = useRef(false);
  // Fail closed while loading/unknown; otherwise honor pinLockEnabled (Configuration checkbox).
  const requirePinToLeave =
    parentalControlsLoading ||
    parentalControls == null ||
    parentalControls.pinLockEnabled === true;

  // AU-PLAY-01: entering /child begins the session-scoped child-mode lock — enforced
  // server-side (childModeGate) and client-side (ProtectedRoute) until the caregiver exits.
  // Exit PIN is required only when "Require this PIN to leave the child tablet" is on.
  useEffect(() => {
    if (childId == null || hasEnteredChildModeRef.current) return;
    hasEnteredChildModeRef.current = true;
    enterChildMode(childId);
  }, [childId, enterChildMode]);

  // Keep the child on the tablet: browser Back must not leave /child without a PIN.
  useEffect(() => {
    if (!requirePinToLeave) return;
    const trap = () => {
      window.history.pushState({ auxelChildTablet: 1 }, "", window.location.href);
    };
    trap();
    const onPopState = () => {
      trap();
      setShowExitPin(true);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [requirePinToLeave]);
  const { data: screenTimeStatus } = useScreenTimeStatus(childId, childId != null);
  /**
   * V1-1: why the tablet is screen-time locked right now, or null when it isn't.
   * Intended function: the single signal the render uses to (a) hide Playtime and (b) show the
   * lock banner. Overall: a screen-time limit restricts recreational Playtime only. Talk stays
   * on screen and working, so a child is never left unable to communicate (review rule 1).
   * A failed status request leaves this null, so a lookup failure can't hide anything either.
   */
  const screenTimeLockReason = screenTimeStatus?.locked ? screenTimeStatus.reason : null;
  const { mutate: tickScreenTime } = useScreenTimeTick();

  // One tick per minute while the tablet is actually visible — avoids counting time in a
  // backgrounded tab, and a whole-minute delta avoids rounding loss against an integer column.
  useEffect(() => {
    if (childId == null) return;
    const interval = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      tickScreenTime({ childId, deltaMinutes: 1 });
    }, 60_000);
    return () => clearInterval(interval);
  }, [childId, tickScreenTime]);
  const { mutateAsync: triggerChildSafetySignal } = useChildSafetySignal();
  const { data: uiContract, assessmentSupportLevel } = useAdaptiveUiContract(childId);
  // 2026-10-28: the assessed level comes with the adaptive state; a locked tablet is refused the assessment route.
  const assessedSupportLevel = baselineSupportLevel(assessmentSupportLevel, assessment?.supportLevel);
  const { mutateAsync: applyAdaptive, isPending: isApplyingAdaptive } = useApplyAdaptiveEvent(childId);
  const isBusy = isLogging || isApplyingAdaptive;
  // AU-PLAY-01 (Sev-1 fix): Break/Stop/Neutral-Stop previously rendered unconditionally and
  // resolved entirely client-side (no server round-trip for these two actions), so there was
  // no flag check anywhere in the path. Layers both the existing UI kill switch and the new
  // server-authoritative per-child flag (read off the already-fetched profile, which the
  // tablet cannot itself write — see shared/routes.ts's childProfile.update.input).
  // V1-4: Playtime fails closed. Without the profile the caregiver's Playtime setting is unknown.
  const playtimeUiEnabled = isLearnAndPlayUiEnabled() && profile != null && profile.playtimeEnabled !== false;

  const hasAssessment = Boolean(assessment);
  const effectiveComplexity = assessment?.recommendedComplexity ?? profile?.complexityLevel ?? 1;
  const domainScores = assessment?.domainScores;

  const board = useMemo(
    () => normalizeCommunicationBoard(profile?.communicationBoard),
    [profile?.communicationBoard],
  );
  const enabledBoardIds = useMemo(
    () => board.enabledBoardIds ?? normalizeEnabledBoardIds(undefined),
    [board.enabledBoardIds],
  );
  const aacBoards = useAacBoards(childId);
  const activeBoard = useMemo(
    () => resolveActiveBoard(activeBoardId, aacBoards.data) ?? getAacBoard(activeBoardId),
    [activeBoardId, aacBoards.data],
  );

  useEffect(() => {
    if (childId == null) return;
    const fromProfile = board.activeBoardId;
    const browserStorage =
      typeof window !== "undefined"
        ? (window as Window & { localStorage?: Storage }).localStorage
        : undefined;
    const fromStorage = browserStorage?.getItem(activeBoardStorageKey(childId)) ?? null;
    const next = normalizeActiveBoardId(fromProfile ?? fromStorage, enabledBoardIds);
    setActiveBoardId(next);
    setBoardPageIndex(0);
    setMessageBuffer("");
  }, [childId, board.activeBoardId, enabledBoardIds.join(",")]);

  useEffect(() => {
    setBoardPageIndex(0);
    setMessageBuffer("");
  }, [activeBoardId]);

  const configuredTtsMode = board.voice?.ttsMode ?? "off";
  const voiceTtsMode = configuredTtsMode === "off" ? "browser" : configuredTtsMode;
  const voiceDefaultTone = board.voice?.defaultTone ?? "neutral";

  useEffect(() => {
    if (voiceTtsMode !== "server") return;
    void warmVoiceService();
  }, [voiceTtsMode]);

  const soundPrefOn = (profile?.sensoryPreferences?.sound !== false) && (uiContract?.audioEnabled ?? true);
  const showFeedback = (profile?.sensoryPreferences?.visualFeedback !== false) && (uiContract?.visualFeedbackEnabled ?? true);
  const allowedActions = new Set(uiContract?.allowedActions ?? ["communicate", "playVoice", "openAsl", "startPrompts", "startGames", "enterRegulationMode", "exitRegulationMode"]);
  const adaptiveAssistance = supportLevelUi(
    assessedSupportLevel,
    uiContract
      ? {
          interactionDensity: uiContract.interactionDensity,
          singleFocus: uiContract.singleFocus,
          transitionGate: uiContract.transitionGate,
          communicationSuccessRate: uiContract.metrics.communicationSuccessRate,
          sessionLoadScore: uiContract.metrics.sessionLoadScore,
          stabilityIndex: uiContract.metrics.stabilityIndex,
        }
      : null,
  );
  /** Simple profiles never saw the Learn tab; they now see My World without lessons. */
  const showLessons = profile?.interfaceType !== "simple";
  const learnAndPlayReleased = isLearnAndPlayUiEnabled();
  const effectiveVisibleModes = useMemo<TabletMode[]>(() => {
    const adaptiveModes =
      uiContract?.visibleModes ??
      (profile?.interfaceType === "simple"
        ? (["communicate", "games"] as const)
        : (["communicate", "prompts", "games"] as const));
    const modes: TabletMode[] = [];
    if (adaptiveModes.includes("communicate")) modes.push("communicate");
    // Learn + Play are one tab: visible when either underlying mode is allowed.
    const lessonsVisible = adaptiveModes.includes("prompts") && profile?.interfaceType !== "simple";
    // V1-1: while locked, only Talk is offered. Dropping "world" here is enough to enforce it
    // everywhere: the Playtime tab isn't rendered, requestModeSwitch refuses modes that aren't
    // visible, a ?mode=world link is ignored, and the "active mode must be visible" effect
    // moves a child who is already in Playtime back to Talk when the lock starts.
    // V1-4: the same path keeps Playtime out while the child's settings haven't loaded.
    // S3-2: and when Learn & Play isn't released (V1.0 ships with it off), the tablet offers Talk only.
    if (
      learnAndPlayReleased &&
      screenTimeLockReason == null &&
      profile != null &&
      (lessonsVisible || adaptiveModes.includes("games"))
    ) {
      modes.push("world");
    }
    return modes;
  }, [uiContract?.visibleModes, profile, screenTimeLockReason, learnAndPlayReleased]);

  const lessonPrompts = useMemo(() => {
    const filtered = prompts.filter((prompt) => {
      const isActive = prompt.isActive ?? true;
      return isActive && prompt.complexityLevel <= effectiveComplexity;
    });
    if (domainScores && filtered.length > 0) {
      const scoreFor = (cat: string) =>
        (domainScores as Record<string, number | undefined>)[cat] ?? 2;
      return [...filtered].sort((a, b) => scoreFor(a.skillCategory) - scoreFor(b.skillCategory));
    }
    return filtered;
  }, [prompts, effectiveComplexity, domainScores]);

  const activePrompt = lessonPrompts[lessonIndex];

  useEffect(() => {
    if (effectiveVisibleModes.includes(activeMode)) return;
    setActiveMode((effectiveVisibleModes[0] as TabletMode) ?? "communicate");
  }, [activeMode, effectiveVisibleModes]);

  useEffect(() => {
    const mode = new URLSearchParams(search).get("mode");
    if (!mode) return;
    const next = initialTabletModeFromSearch(search);
    if (next === activeMode) return;
    if (!effectiveVisibleModes.includes(next)) return;
    setActiveMode(next);
  }, [search, effectiveVisibleModes, activeMode]);

  useEffect(() => {
    return () => {
      if (pendingModeSwitchTimer.current != null) {
        clearTimeout(pendingModeSwitchTimer.current);
      }
    };
  }, []);

  // 2026-10-28: opening Talk for a child starts an adaptive session once, so session demand and sensory load can
  // reset (docs/ADAPTIVE_UI_NOTES.md). The ref keeps re-renders from starting another.
  const sessionStartedFor = useRef<number | null>(null);
  useEffect(() => {
    if (childId == null || sessionStartedFor.current === childId) return;
    sessionStartedFor.current = childId;
    void emitAdaptiveEvent({ eventType: "SESSION_STARTED", payload: {} });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per child; emitAdaptiveEvent is recreated each render
  }, [childId]);

  type AdaptiveTabletEvent =
    | { eventType: "SESSION_STARTED"; payload: Record<string, never> }
    | { eventType: "COMMUNICATION_SUCCEEDED"; payload: { modality: "aac" | "voice"; count?: number } }
    | { eventType: "VOICE_PLAYBACK_REQUESTED"; payload: { provider: "browser" | "server" } }
    | { eventType: "PROMPT_STARTED"; payload: { promptKind: "lesson" | "assessment" } }
    | { eventType: "PROMPT_COMPLETED"; payload: { correct: boolean; responseTimeMs: number } }
    | { eventType: "GAME_STARTED"; payload: {} }
    | { eventType: "GAME_COMPLETED"; payload: { correct: boolean; responseTimeMs?: number } }
    | { eventType: "MODE_SWITCH_REQUESTED"; payload: { mode: "communicate" | "prompts" | "games" } }
    | { eventType: "REGULATION_ENTER_REQUESTED"; payload: {} }
    | { eventType: "REGULATION_EXIT_REQUESTED"; payload: {} }
    | { eventType: "BREAK_REQUESTED"; payload: { source: "talk" | "learn" | "play" | "routine" } }
    | { eventType: "STOP_REQUESTED"; payload: { source: "talk" | "learn" | "play" | "routine" } }
    | {
        eventType: "SENSORY_OVERLOAD_DETECTED";
          payload: { channel: "sound" | "visual" | "haptic"; intensity: number };
        };

  // READY-1 §4.1: adaptive events go to the server one at a time, in the order the child produced them.
  const adaptiveSendChain = useRef<Promise<void>>(Promise.resolve());

  function sendAdaptiveEvent(forChildId: number, event: AdaptiveTabletEvent): Promise<void> {
    const next = adaptiveSendChain.current.then(() =>
      applyAdaptive({
        eventId: globalThis.crypto?.randomUUID?.() ?? `adaptive-${Date.now()}`,
        childId: forChildId,
        schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
        origin: "ui",
        eventType: event.eventType,
        payload: event.payload,
      }).then(
        () => undefined,
        // Adaptive updates should not block the tablet.
        () => undefined,
      ),
    );
    adaptiveSendChain.current = next;
    return next;
  }

  // READY-1 §4.1: Talk successes are grouped (up to 3 s, 20 per event) into one event with a count. The group is sent
  // before any other adaptive event, so the order is kept, and when the page is hidden or the child changes.
  const latestSendAdaptive = useRef(sendAdaptiveEvent);
  latestSendAdaptive.current = sendAdaptiveEvent;
  const successCoalescer = useRef<{ childId: number; coalescer: SuccessCoalescer } | null>(null);

  function coalescerFor(forChildId: number): SuccessCoalescer {
    if (successCoalescer.current?.childId !== forChildId) {
      successCoalescer.current?.coalescer.flush();
      successCoalescer.current = {
        childId: forChildId,
        coalescer: createSuccessCoalescer((modality, count) => {
          void latestSendAdaptive.current(forChildId, {
            eventType: "COMMUNICATION_SUCCEEDED",
            payload: count > 1 ? { modality, count } : { modality },
          });
        }),
      };
    }
    return successCoalescer.current.coalescer;
  }

  useEffect(() => {
    const flushSuccesses = () => successCoalescer.current?.coalescer.flush();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flushSuccesses();
    };
    window.addEventListener("pagehide", flushSuccesses);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flushSuccesses);
      document.removeEventListener("visibilitychange", onVisibility);
      flushSuccesses();
    };
  }, [childId]);

  async function emitAdaptiveEvent(event: AdaptiveTabletEvent): Promise<void> {
    if (childId == null) return;
    const coalescer = coalescerFor(childId);
    if (event.eventType === "COMMUNICATION_SUCCEEDED") {
      coalescer.add(event.payload.modality);
      return;
    }
    coalescer.flush();
    return sendAdaptiveEvent(childId, event);
  }

  /** S5-2: Talk session-log writes that failed this session (diagnostics; never shown to the child). */
  const talkLogFailures = useRef(0);

  async function createLog(
    eventType: string,
    details: string,
    options?: {
      isCorrect?: boolean;
      responseTimeMs?: number;
      payload?: Record<string, unknown>;
      /** S5-2: a Talk log failure isn't shown to the child; the tap is spoken and queued (S5-1). */
      quiet?: boolean;
    },
  ) {
    if (childId == null) {
      toast({
        title: "Profile not ready",
        description: "Load the tablet from a signed-in session with a child profile.",
        variant: "destructive",
      });
      return;
    }
    try {
      const payload = {
        v: 1 as const,
        ...(options?.payload ?? {}),
      };
      await logSession({
        childId,
        eventType,
        details,
        isCorrect: options?.isCorrect,
        responseTimeMs: options?.responseTimeMs,
        payload,
        payloadSchemaVersion: 1,
      });
    } catch {
      if (options?.quiet) {
        talkLogFailures.current += 1;
        if (import.meta.env.DEV) console.warn("[talk] session log not saved; the tap is queued as a tablet event");
        return;
      }
      toast({
        title: "Unable to save progress",
        description: "Check the server connection and try again.",
        variant: "destructive",
      });
    }
  }

  function announce(message: string) {
    setLiveMessage(message);
  }

  function notify(title: string, description: string) {
    announce(`${title}. ${description}`);
    if (!showFeedback) return;
    toast({ title, description, duration: 2000 });
  }

  // VERIFY-6: the same consent the server checks (canCollectChildVoiceTelemetry). False until the
  // profile has loaded, so a failed or slow profile load records nothing.
  const voiceTelemetryConsented = Boolean(profile?.communicationBoard?.voice?.caregiverConsentAt);

  async function speakPhrase(text: string, uiActionId: string) {
    // Spoken AAC is part of communication, not a separate optional activity. Normal adaptive
    // landscapes allow `communicate` and guarantee communication access, but do not list the
    // implementation-level `playVoice` action. Requiring that action made every ordinary Talk
    // tile silently do nothing. Audio preferences remain the authoritative mute control.
    const communicationCanSpeak =
      uiContract?.communicationAlwaysAvailable ?? allowedActions.has("communicate");
    if (!text.trim() || !soundPrefOn || !communicationCanSpeak) return;
    announce(`Speaking: ${text}`);
    try {
      await speakCommunicationPhrase(text, voiceTtsMode, {
        childId: childId ?? undefined,
        uiActionId,
        telemetryConsented: voiceTelemetryConsented,
        emotion: voiceDefaultTone,
        onPrepared: (info) => {
          // AUTHZ-1 F-4: saving a pronunciation is a caregiver setting; a locked tablet never offers it.
          if (
            childId != null &&
            !childModeActive &&
            (info.g2pTokens.length > 0 ||
              info.displayText.trim().split(/\s+/).some((w) => w.length > 8))
          ) {
            setPronunciationReview({
              displayText: info.displayText,
              g2pTokens: info.g2pTokens,
            });
          }
        },
        onServerUnavailable: (failure) => {
          if (configuredTtsMode === "server" && !serverFallbackNotified.current) {
            serverFallbackNotified.current = true;
            toast({
              title: "Using device voice",
              description: "Cloned voice service is offline — falling back to browser speech.",
              duration: 3500,
            });
          }
          // Speaks and records fallback_used / tts_failed together (AUX-60); never rejects.
          void fallbackToBrowserSpeech(text, failure, {
            childId: childId ?? undefined,
            uiActionId,
            telemetryConsented: voiceTelemetryConsented,
          });
        },
      });
    } catch {
      /* TTS must never block communication or crisis escalation */
    }
  }

  function handleBoardChange(nextBoardId: string) {
    setActiveBoardId(nextBoardId);
    if (childId != null && typeof window !== "undefined") {
      window.localStorage.setItem(activeBoardStorageKey(childId), nextBoardId);
    }
  }

  async function handleBoardHotspot(hotspot: AacHotspot) {
    if (!activeBoard) return;

    const tapKey = `${activeBoard.id}:${hotspot.tileId}`;
    const nowMs = Date.now();
    const lastTapMs = lastBoardTapByTileMs.current.get(tapKey) ?? 0;
    if (nowMs - lastTapMs < BOARD_TAP_COOLDOWN_MS) return;
    // V1-6: letters and the crisis tile are never held back by the shared gap.
    const coveredByTapGap = hotspot.kind !== "letter" && !isCrisisTile(hotspot);
    if (coveredByTapGap && !acceptGatedPress(hotspot.tileId)) return;
    lastBoardTapByTileMs.current.set(tapKey, nowMs);

    const payload = {
      boardId: activeBoard.id,
      tileId: hotspot.tileId,
      page: hotspot.page,
      text: hotspot.speak,
      kind: hotspot.kind,
      catalogVersion: aacBoards.data?.catalogVersion ?? AAC_CATALOG_VERSION,
      ...(hotspot.painCategory
        ? { painComposition: { [hotspot.painCategory]: hotspot.label } }
        : {}),
    };

    tabletEvents.enqueue("communication_tap", payload);
    // 2026-10-28 (V1-3 §3): a distress tile is a hard moment the child reported; it gets its own record so the
    // caregiver sees it (Progress, "From the tablet"). Board and tile only, no free text.
    if (hotspot.adaptiveSignal === "distress") {
      tabletEvents.enqueue("distress_reported", { boardId: activeBoard.id, tileId: hotspot.tileId });
    }
    // S5-2: the session log never delays the child's voice or the next tap.
    void createLog("communication", `${activeBoard.title}: ${hotspot.speak}`, {
      payload: {
        boardId: activeBoard.id,
        text: hotspot.speak,
        kind: hotspot.kind,
        label: activeBoard.title,
      },
      quiet: true,
    });

    if (hotspot.kind === "letter") {
      setMessageBuffer((prev) => appendSpelledLetter(prev, hotspot.speak));
      return;
    }

    if (activeBoard.layout === "spell") {
      setMessageBuffer((prev) => (prev ? `${prev} ${hotspot.speak}` : hotspot.speak));
    }

    const isCrisisSafety =
      hotspot.kind === "safety" && hotspot.routeTo === "crisis" && childId != null;

    // Crisis escalation must never wait on TTS or adaptive telemetry.
    // S5-2 deliberately leaves this path as it was (D3: Crisis Engine unchanged): its speech still
    // follows the crisis request. Whether it should is an open safety decision (S5-2 doc §2).
    if (isCrisisSafety) {
      // SAF-02: the cooldown starts only after the server confirms the alert (crisisSignalGuard.ts).
      await handleCrisisPress({
        state: crisisSignalState,
        now: Date.now,
        send: () =>
          triggerChildSafetySignal({
            childId,
            boardId: activeBoard.id,
            tileId: hotspot.tileId,
          }),
        notify,
        onError: (err) => {
          if (import.meta.env.DEV) console.warn("[crisis] safety signal not sent; the child was asked to try again", err);
        },
      });

      void speakPhrase(hotspot.speak, "boardTileTap");
      void emitAdaptiveEvent({
        eventType: "COMMUNICATION_SUCCEEDED",
        payload: { modality: "aac" },
      });
      if (hotspot.adaptiveSignal === "distress") {
        void emitAdaptiveEvent({
          eventType: "SENSORY_OVERLOAD_DETECTED",
          payload: { channel: "visual", intensity: 0.7 },
        });
      }
      return;
    }

    void speakPhrase(hotspot.speak, "boardTileTap");
    void emitAdaptiveEvent({
      eventType: "COMMUNICATION_SUCCEEDED",
      payload: { modality: "aac" },
    });

    if (hotspot.adaptiveSignal === "distress") {
      void emitAdaptiveEvent({
        eventType: "SENSORY_OVERLOAD_DETECTED",
        payload: { channel: "visual", intensity: 0.7 },
      });
    }

    if (activeBoard.layout !== "spell") {
      notify("Message sent", hotspot.speak);
    }
  }

  async function handlePainCompose(
    statement: string,
    parts: { location?: string; quality?: string; severity?: string },
    reportsPain: boolean,
  ) {
    if (!activeBoard) return;
    // V1-6: a pain pick is a board button, so it shares the tap gap.
    if (!acceptTapGapPress()) return;
    tabletEvents.enqueue("communication_tap", {
      boardId: activeBoard.id,
      tileId: "pain-composed",
      text: statement,
      kind: "scale-point",
      painComposition: parts,
    });
    // A pain message is a hard moment the child reported (V1-3 §3); "No pain" is not.
    if (reportsPain) tabletEvents.enqueue("distress_reported", { boardId: activeBoard.id, tileId: "pain-composed" });
    void speakPhrase(statement, "painScaleCompose");
    void createLog("communication", statement, {
      payload: { text: statement, kind: "pain_scale" },
      quiet: true,
    });
    void emitAdaptiveEvent({
      eventType: "COMMUNICATION_SUCCEEDED",
      payload: { modality: "aac" },
    });
    notify("Pain message sent", statement);
  }

  async function requestModeSwitch(nextMode: TabletMode) {
    if (nextMode === activeMode) return;
    if (!effectiveVisibleModes.includes(nextMode)) return;
    if (uiContract?.transitionGate && pendingModeSwitch !== nextMode) {
      setPendingModeSwitch(nextMode);
      if (pendingModeSwitchTimer.current != null) {
        clearTimeout(pendingModeSwitchTimer.current);
      }
      pendingModeSwitchTimer.current = setTimeout(() => {
        setPendingModeSwitch(null);
        pendingModeSwitchTimer.current = null;
      }, PENDING_MODE_SWITCH_TTL_MS);
      toast({
        title: "Confirm switch",
        description: `Tap ${nextMode === "world" ? "Playtime" : "Talk"} again to switch modes.`,
        duration: 1800,
      });
      return;
    }
    if (pendingModeSwitchTimer.current != null) {
      clearTimeout(pendingModeSwitchTimer.current);
      pendingModeSwitchTimer.current = null;
    }
    setPendingModeSwitch(null);
    setActiveMode(nextMode);
    setLocation(`/child?mode=${modeQueryForTabletMode(nextMode)}`);
    const adaptiveMode = adaptiveModeForTabletMode(nextMode);
    tabletEvents.enqueue("mode_switch", { mode: adaptiveMode });
    await emitAdaptiveEvent({
      eventType: "MODE_SWITCH_REQUESTED",
      payload: { mode: adaptiveMode },
    });
  }

  async function startLesson() {
    if (!allowedActions.has("startPrompts")) return;
    if (!lessonPrompts.length) {
      toast({
        title: "No prompts ready",
        description: "Add or enable prompts before starting a lesson.",
        variant: "destructive",
      });
      return;
    }

    setLessonActive(true);
    setLessonIndex(0);
    setLessonFeedback(null);
    setLessonStartedAt(Date.now());
    tabletEvents.enqueue("prompt_started", { promptText: lessonPrompts[0].promptText });
    await createLog("prompt_started", `Lesson started: ${lessonPrompts[0].promptText}`, {
      payload: { promptText: lessonPrompts[0].promptText },
    });
    await emitAdaptiveEvent({
      eventType: "PROMPT_STARTED",
      payload: { promptKind: "lesson" },
    });
    announce("Lesson started");
  }

  async function onLearnerSupport(action: LearnerSupportAction, source: "talk" | "learn" | "play" | "routine") {
    tabletEvents.enqueue(action, { source });
    // S5-2: Break/Stop/Help respond at once; logging and adaptive telemetry run alongside.
    void createLog(action, `Learner ${action} from ${source}`, {
      payload: { source },
      quiet: source === "talk",
    });
    if (action === "break_requested" || action === "stop_requested") {
      void emitAdaptiveEvent({
        eventType: action === "break_requested" ? "BREAK_REQUESTED" : "STOP_REQUESTED",
        payload: { source },
      });
    }
    // V1-3 §7: Break gives the child an actual break (the calm view), not just a toast.
    if (action === "break_requested") openCalmBreak(source);
    if (action === "stop_requested") {
      const stop = applyStopRequested();
      setInteractionState(stop.interactionState);
      if (stop.preserveDraft && childId != null) {
        await flushDraftSave(String(childId), getOrCreateLapSessionId(childId));
      }
      setShowNeutralStop(stop.showNeutralStopOptions);
      // Never setLocation("/support") or force supportMode.
      if (lessonActive) {
        setLessonActive(false);
        setLessonFeedback(null);
        setLessonStartedAt(null);
      }
    }
    const label =
      action === "break_requested"
        ? "Break"
        : action === "stop_requested"
          ? "Stopped"
          : action === "more_time_requested"
            ? "More time"
            : "Help";
    announce(label);
    if (showFeedback) {
      toast({ title: label, duration: 2200 });
    }
  }

  /**
   * Single entry point for header + tray fast-support taps.
   * Mapped ids (break/stop/help/more_time) reuse onLearnerSupport; new ids
   * post functional_support_events only.
   */
  async function onFastSupportById(responseId: DefaultSupportResponseId) {
    const item = DEFAULT_FAST_SUPPORT_TRAY.find((row) => row.id === responseId);
    if (!item) return;
    // Only the functional_support_events path needs an identified child; mapped
    // actions still flow through onLearnerSupport, which reports its own state.
    if (!item.learnerSupportAction && childId == null) return;
    // V1-6: header and tray support share the Talk gap (Help and Stop skip it, V1-16), and speak as in the Talk row.
    if (!acceptGatedPress(item.id)) return;
    if (item.learnerSupportAction) void speakPhrase(item.label, "talkSupportWord");
    const source = activeMode === "world" ? "play" : "talk";
    // Galaxy has no selected FS context; fingerprint context is "".
    const kind = await dispatchFastSupport({
      item,
      childId: childId == null ? "" : String(childId),
      sessionId: childId == null ? "" : getOrCreateLapSessionId(childId),
      onLearnerSupport: (action) => void onLearnerSupport(action, source),
    });
    if (kind === "functional_support") {
      announce(item.label);
      toast({ title: item.label, duration: 2200 });
    }
  }

  /**
   * V1-3: a Talk support word speaks like a board tile. Support requests (Help, Break, Stop,
   * More time) are logged through onLearnerSupport exactly as from the header or tray; No and
   * All done are communication, logged as a Core 40 tap. Never depends on Learn & Play.
   */
  async function onTalkSupportWord(word: TalkSupportWord) {
    // S5-2 / V1-6: Talk stays enabled during requests; presses are paced by the shared tap gap, as tiles are.
    if (!acceptGatedPress(word.id)) return;
    if (word.learnerSupportAction) {
      void speakPhrase(word.label, "talkSupportWord");
      await onLearnerSupport(word.learnerSupportAction, "talk");
      return;
    }
    tabletEvents.enqueue("communication_tap", {
      boardId: "core",
      tileId: word.id,
      text: word.label,
      kind: "phrase",
      catalogVersion: aacBoards.data?.catalogVersion ?? AAC_CATALOG_VERSION,
    });
    void speakPhrase(word.label, "talkSupportWord");
    void createLog("communication", `Talk: ${word.label}`, {
      payload: { boardId: "core", text: word.label, kind: "phrase", label: "Talk" },
      quiet: true,
    });
    void emitAdaptiveEvent({
      eventType: "COMMUNICATION_SUCCEEDED",
      payload: { modality: "aac" },
    });
  }

  /**
   * V1-3 §7: the calm break view. Logged as calm mode on the tablet (the BLM's regulation count) and sent to the
   * adaptive engine. Talk is never blocked: the view keeps Help, No and All done, and closing it returns to the board.
   */
  function openCalmBreak(source: "talk" | "learn" | "play" | "routine") {
    if (supportOverlayOpen) return;
    setSupportOverlayOpen(true);
    tabletEvents.enqueue("regulation_enter_requested", { source });
    void emitAdaptiveEvent({ eventType: "REGULATION_ENTER_REQUESTED", payload: {} });
  }

  function closeCalmBreak() {
    setSupportOverlayOpen(false);
    tabletEvents.enqueue("regulation_exit_requested", {});
    void emitAdaptiveEvent({ eventType: "REGULATION_EXIT_REQUESTED", payload: {} });
    announce("Ready for more");
  }

  function onNeutralStopChoose(option: NeutralStopOption) {
    const resolved = resolveNeutralStopOption(option);
    setInteractionState(resolved.interactionState);
    setShowNeutralStop(false);
    if (resolved.openSupportOverlay) {
      openCalmBreak("talk");
    }
    if (resolved.openQuietScreen) {
      setQuietScreenOpen(true);
    }
    if (resolved.returnToHomeBoard) {
      handleBoardChange(normalizeActiveBoardId(board.activeBoardId ?? null, enabledBoardIds));
      setBoardPageIndex(0);
      setMessageBuffer("");
    }
    if (resolved.navigateTo) {
      setLocation(resolved.navigateTo);
    }
  }

  async function onLadderSkip(step: LearnLadderStep) {
    const candidate = learnLadderCandidate(step, { outcome: "declined" });
    try {
      await fetch("/api/instructional/candidates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ childId, candidate, outcome: "declined" }),
      });
    } catch {
      /* skip still must not score the item */
    }
  }

  async function submitPromptAnswer(selectedAnswer: string) {
    if (!activePrompt || lessonFeedback) return;

    const isCorrect = selectedAnswer === activePrompt.expectedResponse;
    const responseTimeMs = lessonStartedAt ? Date.now() - lessonStartedAt : undefined;

    setLessonFeedback({ isCorrect, selectedAnswer });

    tabletEvents.enqueue("prompt_answered", {
      promptText: activePrompt.promptText,
      selectedAnswer,
      expectedResponse: activePrompt.expectedResponse,
      isCorrect,
      responseTimeMs: responseTimeMs ?? null,
    });
    await createLog("prompt_response", `${activePrompt.promptText} -> ${selectedAnswer}`, {
      isCorrect,
      responseTimeMs,
      payload: {
        promptText: activePrompt.promptText,
        selectedAnswer,
        correct: isCorrect,
      },
    });
    await emitAdaptiveEvent({
      eventType: "PROMPT_COMPLETED",
      payload: { correct: isCorrect, responseTimeMs: responseTimeMs ?? 0 },
    });

    if (typeof responseTimeMs === "number") {
      const median = medianMs(responseTimesMs.current);
      responseTimesMs.current = [...responseTimesMs.current, responseTimeMs].slice(-20);
      const latencyAction = latencyActionIfSlower(responseTimeMs, median ?? 0);
      if (latencyAction) {
        const candidate = latencySupportCandidate(latencyAction, {
          trialMs: responseTimeMs,
          medianMs: median ?? 0,
        });
        void fetch("/api/instructional/candidates", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ childId, candidate }),
        }).catch(() => undefined);
      }
    }

    notify(
      isCorrect ? "Great work" : "Try again next time",
      isCorrect
        ? `${selectedAnswer} was the right choice.`
        : `The expected response was ${activePrompt.expectedResponse}.`,
    );
  }

  async function advanceLesson() {
    if (!activePrompt) return;

    const nextIndex = lessonIndex + 1;
    if (nextIndex >= lessonPrompts.length) {
      setLessonActive(false);
      setLessonFeedback(null);
      setLessonStartedAt(null);
      tabletEvents.enqueue("prompt_completed", { count: lessonPrompts.length });
      await createLog("prompt_completed", `Completed ${lessonPrompts.length} lesson prompts`, {
        payload: { completedCount: lessonPrompts.length },
      });
      notify("Lesson complete", "Nice job finishing the lesson.");
      return;
    }

    const nextPrompt = lessonPrompts[nextIndex];
    setLessonIndex(nextIndex);
    setLessonFeedback(null);
    setLessonStartedAt(Date.now());
    tabletEvents.enqueue("prompt_started", { promptText: nextPrompt.promptText });
    await createLog("prompt_started", `Next prompt: ${nextPrompt.promptText}`, {
      payload: { promptText: nextPrompt.promptText },
    });
  }

  function handleGalaxyDomainSelect(domainId: DomainId) {
    const label = DOMAINS[domainId].label;
    tabletEvents.enqueue("game_started", { surface: "galaxy", domainId, label });
    void createLog("game_started", `Galaxy domain selected: ${label}`, {
      payload: { domainId, label },
    });
    void emitAdaptiveEvent({ eventType: "GAME_STARTED", payload: {} });
    announce(label);
  }

  if (activeChildId == null) {
    return (
      <div className="child-tablet-surface h-screen w-screen flex flex-col items-center justify-center gap-4 bg-background text-foreground px-6 text-center">
        <p className="text-lg font-semibold">No child profile selected</p>
        <p className="text-muted-foreground">
          Open the dashboard, choose a child, then return to the tablet.
        </p>
        <Link
          href="/dashboard"
          className="rounded-2xl bg-primary px-6 py-3 font-semibold text-primary-foreground"
        >
          Go to dashboard
        </Link>
      </div>
    );
  }

  if (profileLoading) {
    return (
      <div className="child-tablet-surface h-screen w-screen flex items-center justify-center bg-background text-foreground">
        <div
          className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"
          aria-label="Loading child profile"
        />
      </div>
    );
  }

  // V1-4: a failed load is not a missing profile. Talk opens on the standard board (below).
  if (!profile && !profileLoadFailed) {
    return (
      <div className="child-tablet-surface h-screen w-screen flex flex-col items-center justify-center gap-4 bg-background text-foreground px-6 text-center">
        <p className="text-lg font-semibold">Child profile not found</p>
        <p className="text-muted-foreground">
          Create or select a child profile from the dashboard first.
        </p>
        <Link
          href="/dashboard/config"
          className="rounded-2xl bg-primary px-6 py-3 font-semibold text-primary-foreground"
        >
          Open configuration
        </Link>
      </div>
    );
  }

  return (
    <div
      className="child-tablet-surface relative h-screen w-screen overflow-hidden flex flex-col text-foreground"
      data-interaction-state={interactionState}
    >
      <TabletLiveRegion message={liveMessage} />
      {profileLoadFailed && !profile && (
        <ProfileLoadNotice retrying={profileRefetching} onRetry={() => void refetchProfile()} />
      )}
      <PinExitModal
        open={showExitPin}
        onClose={() => setShowExitPin(false)}
        onVerified={(pin) => {
          setShowExitPin(false);
          void exitChildMode(pin)
            .then(() => setLocation("/"))
            .catch(() => {
              setShowExitPin(true);
            });
        }}
      />
      <header className="h-20 bg-white/85 backdrop-blur-md border-b border-sky-100/80 shadow-sm flex items-center justify-between px-6 z-20">
        <button
          type="button"
          aria-label="Exit tablet"
          onClick={() => {
            if (requirePinToLeave) {
              setShowExitPin(true);
              return;
            }
            void exitChildMode(undefined)
              .then(() => setLocation("/"))
              .catch(() => {
                setShowExitPin(true);
              });
          }}
          className="w-14 h-14 rounded-full bg-sky-50 flex items-center justify-center text-sky-600 hover:bg-sky-100 transition-colors tablet-button-press"
        >
          <ArrowLeft className="w-8 h-8" />
        </button>

        <div className="flex gap-4">
          {effectiveVisibleModes.includes("communicate") && (
            <TabButton
              active={activeMode === "communicate"}
              onClick={() => void requestModeSwitch("communicate")}
              icon={<MessageSquare className="w-8 h-8" />}
              label="Talk"
              color="bg-primary text-primary-foreground"
            />
          )}
          {effectiveVisibleModes.includes("world") && (
            <TabButton
              active={activeMode === "world"}
              onClick={() => void requestModeSwitch("world")}
              icon={<Gamepad2 className="w-8 h-8" />}
              label="Playtime"
              color={
                allowedActions.has("startGames") || allowedActions.has("startPrompts")
                  ? "bg-secondary text-secondary-foreground"
                  : "bg-slate-400 text-white"
              }
            />
          )}
        </div>

        <div className="flex items-center gap-3">
          {/* Delegated to the play-comm Fast Support path so the header and the
              in-panel tray share one Break/Stop behaviour (Stop = neutral options only).
              AU-PLAY-01: gated on playtimeUiEnabled — these two actions resolve entirely
              client-side with no server round-trip, so this IS the enforcement point. */}
          {playtimeUiEnabled && (
            <>
              <button
                type="button"
                data-testid="learner-break"
                disabled={isBusy}
                aria-disabled={tapGapActive ? true : undefined}
                onClick={() => void onFastSupportById("break")}
                className="play-comm-header-support px-4 py-2 rounded-2xl text-sm font-semibold bg-sky-100 text-sky-950 border border-sky-200 hover:bg-sky-200 disabled:opacity-50 aria-disabled:opacity-50"
              >
                Break
              </button>
              <button
                type="button"
                data-testid="learner-stop"
                disabled={isBusy}
                onClick={() => void onFastSupportById("stop")}
                className="play-comm-header-support px-4 py-2 rounded-2xl text-sm font-semibold bg-rose-100 text-rose-950 border border-rose-200 hover:bg-rose-200 disabled:opacity-50 aria-disabled:opacity-50"
              >
                Stop
              </button>
            </>
          )}
          {allowedActions.has("exitRegulationMode") && (
            <button
              type="button"
              data-testid="exit-calm-mode"
              disabled={isBusy}
              onClick={() => {
                void emitAdaptiveEvent({
                  eventType: "REGULATION_EXIT_REQUESTED",
                  payload: {},
                }).then(() => {
                  announce("Ready for more activities");
                  toast({
                    title: "Ready for more",
                    description: "Learn and Play can come back when the tablet settles.",
                    duration: 2500,
                  });
                });
              }}
              className="px-4 py-2 rounded-2xl text-sm font-semibold bg-amber-100 text-amber-950 border border-amber-200 hover:bg-amber-200 disabled:opacity-50"
            >
              Ready for more
            </button>
          )}
          <AvatarPicker
            avatar={profile?.avatar}
            name={profile?.name || "Child"}
            disabled={isBusy || isUpdatingProfile}
            onSelect={(avatarId) => {
              if (childId == null) return;
              void updateChildProfile({ childId, avatar: avatarId }).catch(() => {
                toast({
                  title: "Couldn’t save avatar",
                  description: "Try again in a moment.",
                  variant: "destructive",
                });
              });
            }}
          />
        </div>
      </header>

      {/* V1-1: the lock banner sits above <main>, never in place of it, so the Talk board below
          stays visible and tappable while a caregiver unlocks. Previously a locked tablet
          returned the lock screen instead of the whole tablet, which removed Talk. */}
      {screenTimeLockReason != null && childId != null && (
        <ScreenTimeLockedScreen
          childId={childId}
          reason={screenTimeLockReason}
          onExit={(pin) => {
            void exitChildMode(pin)
              .then(() => setLocation("/"))
              .catch(() => {
                setShowExitPin(true);
              });
          }}
        />
      )}

      {/* min-h-0: without it this flex child can't shrink below its content, so with the screen-time banner above it
          the Talk board was pushed under the clipped bottom edge and its tiles couldn't be reached (synthetics
          caregiver.screen_time, 2026-11-25). overflow-y-auto: when the screen is too short, Talk scrolls. */}
      <main className="flex-1 min-h-0 overflow-y-auto relative p-6">
        <AnimatePresence mode="wait">
          {activeMode === "communicate" && (
            <TalkModePanel
              reduceMotion={reduceMotion}
              enabledBoardIds={enabledBoardIds}
              activeBoardId={activeBoardId}
              activeBoard={activeBoard}
              boardPageIndex={boardPageIndex}
              messageBuffer={messageBuffer}
              // S5-2: Talk is never disabled by a pending request; taps are paced by the cooldown.
              isBusy={false}
              tapGapActive={tapGapActive}
              childId={childId}
              supportLevel={assessedSupportLevel}
              assistanceUi={adaptiveAssistance}
              adaptiveRuntime={
                uiContract
                  ? {
                      interactionDensity: uiContract.interactionDensity,
                      singleFocus: uiContract.singleFocus,
                      transitionGate: uiContract.transitionGate,
                      communicationSuccessRate: uiContract.metrics.communicationSuccessRate,
                      sessionLoadScore: uiContract.metrics.sessionLoadScore,
                      stabilityIndex: uiContract.metrics.stabilityIndex,
                    }
                  : null
              }
              pronunciationReview={pronunciationReview}
              onBoardChange={handleBoardChange}
              onPageChange={setBoardPageIndex}
              onTileTap={(tile) => void handleBoardHotspot(tile)}
              onSupportWord={(word) => void onTalkSupportWord(word)}
              onPainCompose={(statement, parts, reportsPain) => void handlePainCompose(statement, parts, reportsPain)}
              onClearMessage={() => setMessageBuffer("")}
              onSpaceMessage={() => setMessageBuffer(appendSpelledSpace)}
              onSpeakMessage={() => {
                if (!messageBuffer.trim()) return;
                void speakPhrase(messageBuffer.trim(), "messageBarSpeak");
                tabletEvents.enqueue("communication_tap", {
                  boardId: activeBoard?.id ?? "alphabet",
                  tileId: "spelled-message",
                  text: messageBuffer.trim(),
                  kind: "phrase",
                });
                void createLog("communication", messageBuffer.trim(), {
                  payload: {
                    boardId: activeBoard?.id ?? "alphabet",
                    text: messageBuffer.trim(),
                    kind: "phrase",
                  },
                });
                notify("Message spoken", messageBuffer.trim());
              }}
              onPronunciationDismiss={() => setPronunciationReview(null)}
              onPronunciationSaved={() =>
                toast({
                  title: "Pronunciation saved",
                  description: "AuXel will use your correction next time.",
                })
              }
            />
          )}

          {activeMode === "world" && childId != null && (
            <ErrorBoundary
              fallbackTitle="Playtime paused"
              fallbackDescription="Ask a grown-up for help. Talk still works for messages and safety."
            >
              <MyWorldPanel
                reduceMotion={reduceMotion}
                childId={childId}
                canStartGames={allowedActions.has("startGames")}
                domainScores={domainScores ?? null}
                profileComplexity={effectiveComplexity}
                onDomainSelect={handleGalaxyDomainSelect}
                showLessons={showLessons}
                hasAssessment={hasAssessment}
                lessonActive={lessonActive}
                activePrompt={activePrompt}
                lessonPrompts={lessonPrompts}
                lessonIndex={lessonIndex}
                lessonFeedback={lessonFeedback}
                isBusy={isBusy}
                canStartPrompts={allowedActions.has("startPrompts")}
                maxSimultaneousChoices={uiContract?.maxSimultaneousChoices ?? 4}
                instructionalSupport={profile?.instructionalSupport ?? DEFAULT_INSTRUCTIONAL_SUPPORT}
                assistanceUi={adaptiveAssistance}
                onStartLesson={() => void startLesson()}
                onSubmitAnswer={(answer) => void submitPromptAnswer(answer)}
                onAdvance={() => void advanceLesson()}
                onLadderSkip={(step) => void onLadderSkip(step)}
                onLearnerSupport={(action, source) => void onLearnerSupport(action, source)}
              />
            </ErrorBoundary>
          )}
        </AnimatePresence>
      </main>
      {/* V1-3: Stop is reachable from Talk with Learn & Play off, so its options are too. */}
      <NeutralStopOptions visible={showNeutralStop} onChoose={onNeutralStopChoose} />
      {supportOverlayOpen ? (
        <div
          className="play-comm-shell__support-takeover flex flex-col items-center justify-center gap-6 text-center"
          role="dialog"
          aria-modal="true"
          aria-label="Break time"
          data-testid="explicit-support-overlay"
        >
          <p className="play-comm-neutral-stop__title">Break time. Take a slow breath.</p>
          {/* The child can still say what they need during a break. */}
          <TalkSupportRow
            disabled={false}
            paused={tapGapActive}
            only={["help", "no", "all_done"]}
            onSelect={(word) => void onTalkSupportWord(word)}
          />
          <button
            type="button"
            className="play-comm-neutral-stop__btn"
            data-testid="calm-break-ready"
            onClick={closeCalmBreak}
          >
            Ready for more
          </button>
        </div>
      ) : null}
      {quietScreenOpen ? (
        <QuietTimeScreen
          paused={tapGapActive}
          onSupportWord={(word) => void onTalkSupportWord(word)}
          onReady={() => {
            setQuietScreenOpen(false);
            setInteractionState("active");
          }}
        />
      ) : null}
    </div>
  );
}
