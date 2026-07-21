import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import {
  Gamepad2,
  MessageSquare,
  ArrowLeft,
  Star,
  CheckCircle2,
  Trophy,
} from "lucide-react";
import { useCreateSessionLog } from "@/hooks/use-session-logs";
import { useChildProfile, useUpdateChildProfile } from "@/hooks/use-child-profile";
import { usePrompts } from "@/hooks/use-prompts";
import { useSkillAssessment } from "@/hooks/use-skill-assessment";
import { useActiveChild } from "@/hooks/use-active-child";
import { useToast } from "@/hooks/use-toast";
import { useAdaptiveUiContract, useApplyAdaptiveEvent } from "@/hooks/use-adaptive-state";
import { useTabletEvents } from "@/hooks/use-tablet-events";
import { useChildSafetySignal } from "@/hooks/use-child-safety-signal";
import { BoardTileGrid } from "@/components/child/BoardTileGrid";
import { BoardPicker } from "@/components/child/BoardPicker";
import { AvatarPicker } from "@/components/child/AvatarPicker";
import { MessageBar } from "@/components/child/MessageBar";
import { PronunciationFeedback } from "@/components/child/PronunciationFeedback";
import { PainScaleComposer } from "@/components/child/PainScaleComposer";
import {
  COMMUNICATION_CARD_COPY,
  normalizeCommunicationBoard,
  orderIntentsForAssessment,
} from "@shared/communicationBoard";
import {
  getAacBoard,
  normalizeActiveBoardId,
  normalizeEnabledBoardIds,
  DEFAULT_ENABLED_BOARD_IDS,
  type AacHotspot,
} from "@shared/communicationBoards";
import { speakCommunicationPhrase, speakBrowserText, warmVoiceService } from "@/lib/voiceTts";
import type { CommunicationIntentKey, Prompt } from "@shared/schema";

type Mode = "communicate" | "prompts" | "games";
type CommunicationIntent = CommunicationIntentKey;

type PromptFeedback = {
  isCorrect: boolean;
  selectedAnswer: string;
};

type GameChallenge = {
  label: string;
  prompt: string;
  correctIntent: CommunicationIntent;
};

type GameFeedback = {
  isCorrect: boolean;
  selectedIntent: CommunicationIntent;
};

const ASL_DICTIONARY_BASE = "https://www.signasl.org/sign";
const ACTIVE_BOARD_STORAGE_PREFIX = "auxel_active_board_v1:";

function activeBoardStorageKey(childId: number) {
  return `${ACTIVE_BOARD_STORAGE_PREFIX}${childId}`;
}

/* American Sign Language – common signs (links to real ASL videos on SignASL.org) */
const ASL_COMMON_SIGNS: Array<{ label: string; signPath: string }> = [
  { label: "Want", signPath: "want" },
  { label: "Help", signPath: "help" },
  { label: "Stop", signPath: "stop" },
  { label: "Sick / Feel bad", signPath: "sick" },
  { label: "More", signPath: "more" },
  { label: "Done / Finish", signPath: "finish" },
  { label: "Yes", signPath: "yes" },
  { label: "No", signPath: "no" },
  { label: "Please", signPath: "please" },
  { label: "Thank you", signPath: "thank-you" },
  { label: "Bathroom", signPath: "bathroom" },
  { label: "Hungry", signPath: "hungry" },
  { label: "Thirsty", signPath: "thirsty" },
  { label: "Hurt / Pain", signPath: "hurt" },
  { label: "Happy", signPath: "happy" },
  { label: "Sad", signPath: "sad" },
  { label: "Scared", signPath: "scared" },
  { label: "Tired", signPath: "tired" },
  { label: "Sorry", signPath: "sorry" },
  { label: "Water", signPath: "water" },
  { label: "Food", signPath: "food" },
  { label: "Mom", signPath: "mother" },
  { label: "Dad", signPath: "father" },
  { label: "I love you", signPath: "i-love-you" },
];

const gameChallenges: GameChallenge[] = [
  {
    label: "Need",
    prompt: "You want a snack. Which button should you use?",
    correctIntent: "need",
  },
  {
    label: "Help",
    prompt: "You cannot open a jar. Which button should you use?",
    correctIntent: "help",
  },
  {
    label: "Stop",
    prompt: "A sound is too loud and you want it to stop. Which button should you use?",
    correctIntent: "refusal",
  },
  {
    label: "Feel Bad",
    prompt: "Your tummy hurts. Which button should you use?",
    correctIntent: "distress",
  },
];

function getPromptOptions(prompt: Prompt): string[] {
  return Array.isArray(prompt.options)
    ? prompt.options.filter((option): option is string => typeof option === "string")
    : [];
}

export default function ChildTablet() {
  const [activeMode, setActiveMode] = useState<Mode>("communicate");
  const [pendingModeSwitch, setPendingModeSwitch] = useState<Mode | null>(null);
  const [lessonIndex, setLessonIndex] = useState(0);
  const [lessonFeedback, setLessonFeedback] = useState<PromptFeedback | null>(null);
  const [lessonStartedAt, setLessonStartedAt] = useState<number | null>(null);
  const [lessonActive, setLessonActive] = useState(false);
  const [gameIndex, setGameIndex] = useState(0);
  const [gameScore, setGameScore] = useState(0);
  const [gameFeedback, setGameFeedback] = useState<GameFeedback | null>(null);
  const [gameStartedAt, setGameStartedAt] = useState<number | null>(null);
  const [gameActive, setGameActive] = useState(false);
  const [activeBoardId, setActiveBoardId] = useState(DEFAULT_ENABLED_BOARD_IDS[0] ?? "daily-activities");
  const [boardPageIndex, setBoardPageIndex] = useState(0);
  const [messageBuffer, setMessageBuffer] = useState("");
  const { activeChildId } = useActiveChild();
  const { mutateAsync: logSession, isPending: isLogging } = useCreateSessionLog();
  const { data: profile, isLoading: profileLoading } = useChildProfile(activeChildId);
  const { mutateAsync: updateChildProfile, isPending: isUpdatingProfile } = useUpdateChildProfile();
  const { data: assessment } = useSkillAssessment(activeChildId);
  const { data: prompts = [] } = usePrompts();
  const { toast } = useToast();
  const serverFallbackNotified = useRef(false);
  const [pronunciationReview, setPronunciationReview] = useState<{
    displayText: string;
    g2pTokens: string[];
  } | null>(null);
  const childId = profile?.id ?? activeChildId ?? null;
  const tabletEvents = useTabletEvents(childId);
  const { mutateAsync: triggerChildSafetySignal } = useChildSafetySignal();
  const { data: uiContract } = useAdaptiveUiContract(childId);
  const { mutateAsync: applyAdaptive, isPending: isApplyingAdaptive } = useApplyAdaptiveEvent(childId);
  const isBusy = isLogging || isApplyingAdaptive;

  // Learn & Play are only usable after an assessment is done (they are driven by it)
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
  const activeBoard = useMemo(() => getAacBoard(activeBoardId), [activeBoardId]);

  useEffect(() => {
    if (childId == null) return;
    const fromProfile = board.activeBoardId;
    const fromStorage =
      typeof window !== "undefined" ? window.localStorage.getItem(activeBoardStorageKey(childId)) : null;
    const next = normalizeActiveBoardId(fromProfile ?? fromStorage, enabledBoardIds);
    setActiveBoardId(next);
    setBoardPageIndex(0);
    setMessageBuffer("");
  }, [childId, board.activeBoardId, enabledBoardIds.join(",")]);

  useEffect(() => {
    setBoardPageIndex(0);
    setMessageBuffer("");
  }, [activeBoardId]);
  const orderedIntents = useMemo(
    () => orderIntentsForAssessment(domainScores),
    [domainScores],
  );
  // A communication device must speak. Honor a configured server voice, but
  // otherwise default to browser TTS (never silent).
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
  const visibleModes = uiContract?.visibleModes ?? (profile?.interfaceType === "simple" ? ["communicate", "games"] : ["communicate", "prompts", "games"]);

  // Used by the Play (recognition game) mode only.
  const communicationCards = useMemo(() => {
    return orderedIntents.map((intent) => {
      const copy = COMMUNICATION_CARD_COPY[intent];
      return {
        intent,
        label: copy.defaultLabel,
        message: copy.message,
        details: copy.details,
      };
    });
  }, [orderedIntents]);

  const lessonPrompts = useMemo(() => {
    const filtered = prompts.filter((prompt) => {
      const isActive = prompt.isActive ?? true;
      return isActive && prompt.complexityLevel <= effectiveComplexity;
    });
    // Prioritize prompts in domains where the child needs more support (lower score)
    if (domainScores && filtered.length > 0) {
      const scoreFor = (cat: string) =>
        (domainScores as Record<string, number | undefined>)[cat] ?? 2;
      return [...filtered].sort((a, b) => {
        const aScore = scoreFor(a.skillCategory);
        const bScore = scoreFor(b.skillCategory);
        return aScore - bScore;
      });
    }
    return filtered;
  }, [prompts, effectiveComplexity, domainScores]);

  const activePrompt = lessonPrompts[lessonIndex];
  const roundCount = Math.min(
    gameChallenges.length,
    Math.max(2, effectiveComplexity),
  );
  const activeGameChallenges = gameChallenges.slice(0, roundCount);
  const activeGameChallenge = activeGameChallenges[gameIndex];

  useEffect(() => {
    if (visibleModes.includes(activeMode)) {
      return;
    }
    setActiveMode(visibleModes[0] ?? "communicate");
  }, [activeMode, visibleModes]);

  async function emitAdaptiveEvent(
    event:
      | { eventType: "COMMUNICATION_SUCCEEDED"; payload: { modality: "aac" | "voice" } }
      | { eventType: "VOICE_PLAYBACK_REQUESTED"; payload: { provider: "browser" | "server" } }
      | { eventType: "PROMPT_STARTED"; payload: { promptKind: "lesson" | "assessment" } }
      | { eventType: "PROMPT_COMPLETED"; payload: { correct: boolean; responseTimeMs: number } }
      | { eventType: "GAME_STARTED"; payload: {} }
      | { eventType: "GAME_COMPLETED"; payload: { correct: boolean; responseTimeMs?: number } }
      | { eventType: "MODE_SWITCH_REQUESTED"; payload: { mode: Mode } }
      | { eventType: "REGULATION_ENTER_REQUESTED"; payload: {} }
      | { eventType: "REGULATION_EXIT_REQUESTED"; payload: {} }
      | {
          eventType: "SENSORY_OVERLOAD_DETECTED";
          payload: { channel: "sound" | "visual" | "haptic"; intensity: number };
        },
  ) {
    if (childId == null) return;
    try {
      await applyAdaptive({
        eventId: globalThis.crypto?.randomUUID?.() ?? `adaptive-${Date.now()}`,
        childId,
        schemaVersion: 1,
        origin: "ui",
        eventType: event.eventType,
        payload: event.payload,
      });
    } catch {
      // Session logging already surfaces an error path; adaptive updates should not block the tablet.
    }
  }

  async function createLog(
    eventType: string,
    details: string,
    options?: { isCorrect?: boolean; responseTimeMs?: number },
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
      await logSession({
        childId,
        eventType,
        details,
        isCorrect: options?.isCorrect,
        responseTimeMs: options?.responseTimeMs,
      });
    } catch {
      toast({
        title: "Unable to save progress",
        description: "Check the server connection and try again.",
        variant: "destructive",
      });
    }
  }

  function notify(title: string, description: string) {
    if (!showFeedback) {
      return;
    }

    toast({
      title,
      description,
      duration: 2000,
    });
  }

  async function speakPhrase(text: string, uiActionId: string) {
    if (!text.trim() || !soundPrefOn || !allowedActions.has("playVoice")) return;
    // Server (Coqui) voice when configured; always fall back to browser speech
    // so a tapped tile is never silent.
    await speakCommunicationPhrase(text, voiceTtsMode, {
      childId: childId ?? undefined,
      uiActionId,
      emotion: voiceDefaultTone,
      onPrepared: (info) => {
        if (childId != null && (info.g2pTokens.length > 0 || info.displayText.trim().split(/\s+/).some((w) => w.length > 8))) {
          setPronunciationReview({
            displayText: info.displayText,
            g2pTokens: info.g2pTokens,
          });
        }
      },
      onServerUnavailable: () => {
        if (configuredTtsMode === "server" && !serverFallbackNotified.current) {
          serverFallbackNotified.current = true;
          toast({
            title: "Using device voice",
            description: "Cloned voice service is offline — falling back to browser speech.",
            duration: 3500,
          });
        }
        void speakBrowserText(text, { childId: childId ?? undefined }).catch(() => {
          /* browser speech unsupported — nothing else to try */
        });
      },
    });
  }

  function handleBoardChange(nextBoardId: string) {
    setActiveBoardId(nextBoardId);
    if (childId != null && typeof window !== "undefined") {
      window.localStorage.setItem(activeBoardStorageKey(childId), nextBoardId);
    }
  }

  async function handleBoardHotspot(hotspot: AacHotspot) {
    if (!activeBoard) return;

    const payload = {
      boardId: activeBoard.id,
      tileId: hotspot.tileId,
      page: hotspot.page,
      text: hotspot.speak,
      kind: hotspot.kind,
      ...(hotspot.painCategory
        ? { painComposition: { [hotspot.painCategory]: hotspot.label } }
        : {}),
    };

    tabletEvents.enqueue("communication_tap", payload);
    await createLog("communication", `${activeBoard.title}: ${hotspot.speak}`);

    if (hotspot.kind === "letter") {
      // Alphabet: build silently — Speak pronounces the full message.
      setMessageBuffer((prev) => `${prev}${hotspot.speak}`);
      return;
    }

    if (activeBoard.layout === "spell") {
      setMessageBuffer((prev) => (prev ? `${prev} ${hotspot.speak}` : hotspot.speak));
    }

    await speakPhrase(hotspot.speak, "boardTileTap");
    await emitAdaptiveEvent({
      eventType: "COMMUNICATION_SUCCEEDED",
      payload: { modality: "aac" },
    });

    if (hotspot.adaptiveSignal === "distress") {
      await emitAdaptiveEvent({
        eventType: "SENSORY_OVERLOAD_DETECTED",
        payload: { channel: "visual", intensity: 0.7 },
      });
    }

    if (hotspot.kind === "safety" && hotspot.routeTo === "crisis" && childId != null) {
      try {
        const result = await triggerChildSafetySignal({
          childId,
          boardId: activeBoard.id,
          tileId: hotspot.tileId,
        });
        notify("Help is on the way", result.message ?? "A grown-up has been notified.");
      } catch (err) {
        notify("Could not send alert", err instanceof Error ? err.message : "Please try again.");
      }
      return;
    }

    if (activeBoard.layout !== "spell") {
      notify("Message sent", hotspot.speak);
    }
  }

  async function handlePainCompose(
    statement: string,
    parts: { location?: string; quality?: string; severity?: string },
  ) {
    if (!activeBoard) return;
    tabletEvents.enqueue("communication_tap", {
      boardId: activeBoard.id,
      tileId: "pain-composed",
      text: statement,
      kind: "scale-point",
      painComposition: parts,
    });
    await createLog("communication", statement);
    await speakPhrase(statement, "painScaleCompose");
    await emitAdaptiveEvent({
      eventType: "COMMUNICATION_SUCCEEDED",
      payload: { modality: "aac" },
    });
    notify("Pain message sent", statement);
  }

  async function requestModeSwitch(nextMode: Mode) {
    if (nextMode === activeMode) return;
    if (!visibleModes.includes(nextMode)) return;
    if (uiContract?.transitionGate && pendingModeSwitch !== nextMode) {
      setPendingModeSwitch(nextMode);
      toast({
        title: "Confirm switch",
        description: `Tap ${nextMode === "prompts" ? "Learn" : nextMode === "games" ? "Play" : "Talk"} again to switch modes.`,
        duration: 1800,
      });
      return;
    }
    setPendingModeSwitch(null);
    setActiveMode(nextMode);
    tabletEvents.enqueue("mode_switch", { mode: nextMode });
    await emitAdaptiveEvent({
      eventType: "MODE_SWITCH_REQUESTED",
      payload: { mode: nextMode },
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
    await createLog("prompt_started", `Lesson started: ${lessonPrompts[0].promptText}`);
    await emitAdaptiveEvent({
      eventType: "PROMPT_STARTED",
      payload: { promptKind: "lesson" },
    });
  }

  async function submitPromptAnswer(selectedAnswer: string) {
    if (!activePrompt || lessonFeedback) {
      return;
    }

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
    await createLog(
      "prompt_response",
      `${activePrompt.promptText} -> ${selectedAnswer}`,
      { isCorrect, responseTimeMs },
    );
    await emitAdaptiveEvent({
      eventType: "PROMPT_COMPLETED",
      payload: { correct: isCorrect, responseTimeMs: responseTimeMs ?? 0 },
    });

    notify(
      isCorrect ? "Great work" : "Try again next time",
      isCorrect
        ? `${selectedAnswer} was the right choice.`
        : `The expected response was ${activePrompt.expectedResponse}.`,
    );
  }

  async function advanceLesson() {
    if (!activePrompt) {
      return;
    }

    const nextIndex = lessonIndex + 1;
    if (nextIndex >= lessonPrompts.length) {
      setLessonActive(false);
      setLessonFeedback(null);
      setLessonStartedAt(null);
      tabletEvents.enqueue("prompt_completed", { count: lessonPrompts.length });
      await createLog("prompt_completed", `Completed ${lessonPrompts.length} lesson prompts`);
      notify("Lesson complete", "Nice job finishing the lesson.");
      return;
    }

    const nextPrompt = lessonPrompts[nextIndex];
    setLessonIndex(nextIndex);
    setLessonFeedback(null);
    setLessonStartedAt(Date.now());
    tabletEvents.enqueue("prompt_started", { promptText: nextPrompt.promptText });
    await createLog("prompt_started", `Next prompt: ${nextPrompt.promptText}`);
  }

  async function startGame() {
    if (!allowedActions.has("startGames")) return;
    setGameActive(true);
    setGameIndex(0);
    setGameScore(0);
    setGameFeedback(null);
    setGameStartedAt(Date.now());
    tabletEvents.enqueue("game_started", { rounds: roundCount });
    await createLog("game_started", `Started recognition game with ${roundCount} rounds`);
    await emitAdaptiveEvent({
      eventType: "GAME_STARTED",
      payload: {},
    });
  }

  async function submitGameAnswer(selectedIntent: CommunicationIntent) {
    if (!activeGameChallenge || gameFeedback) {
      return;
    }

    const isCorrect = selectedIntent === activeGameChallenge.correctIntent;
    const responseTimeMs = gameStartedAt ? Date.now() - gameStartedAt : undefined;

    setGameFeedback({ isCorrect, selectedIntent });
    if (isCorrect) {
      setGameScore((current) => current + 1);
    }

    tabletEvents.enqueue("game_completed", {
      prompt: activeGameChallenge.prompt,
      selectedIntent,
      expectedIntent: activeGameChallenge.correctIntent,
      isCorrect,
      responseTimeMs: responseTimeMs ?? null,
    });
    await createLog(
      "game_response",
      `${activeGameChallenge.prompt} -> ${selectedIntent}`,
      { isCorrect, responseTimeMs },
    );
    await emitAdaptiveEvent({
      eventType: "GAME_COMPLETED",
      payload: { correct: isCorrect, responseTimeMs },
    });

    notify(
      isCorrect ? "Correct choice" : "Keep practicing",
      isCorrect
        ? "That button matches the situation."
        : `The best match was ${activeGameChallenge.label}.`,
    );
  }

  async function advanceGame() {
    const nextIndex = gameIndex + 1;
    if (nextIndex >= activeGameChallenges.length) {
      const finalScore = gameScore + (gameFeedback?.isCorrect ? 1 : 0);
      setGameActive(false);
      setGameFeedback(null);
      setGameStartedAt(null);
      tabletEvents.enqueue("game_completed", { finalScore, total: activeGameChallenges.length });
      await createLog(
        "game_completed",
        `Finished recognition game with score ${finalScore}/${activeGameChallenges.length}`,
      );
      notify("Game complete", `Score: ${finalScore}/${activeGameChallenges.length}`);
      return;
    }

    setGameIndex(nextIndex);
    setGameFeedback(null);
    setGameStartedAt(Date.now());
  }

  if (activeChildId == null) {
    return (
      <div className="child-tablet-surface h-screen w-screen flex flex-col items-center justify-center gap-4 bg-background text-foreground px-6 text-center">
        <p className="text-lg font-semibold">No child profile selected</p>
        <p className="text-muted-foreground">Open the dashboard, choose a child, then return to the tablet.</p>
        <Link href="/dashboard" className="rounded-2xl bg-primary px-6 py-3 font-semibold text-primary-foreground">
          Go to dashboard
        </Link>
      </div>
    );
  }

  if (profileLoading) {
    return (
      <div className="child-tablet-surface h-screen w-screen flex items-center justify-center bg-background text-foreground">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" aria-label="Loading child profile" />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="child-tablet-surface h-screen w-screen flex flex-col items-center justify-center gap-4 bg-background text-foreground px-6 text-center">
        <p className="text-lg font-semibold">Child profile not found</p>
        <p className="text-muted-foreground">Create or select a child profile from the dashboard first.</p>
        <Link href="/dashboard/config" className="rounded-2xl bg-primary px-6 py-3 font-semibold text-primary-foreground">
          Open configuration
        </Link>
      </div>
    );
  }

  return (
    <div className="child-tablet-surface h-screen w-screen overflow-hidden flex flex-col text-foreground">
      {/* Top Navigation Bar */}
      <header className="h-20 bg-white/85 backdrop-blur-md border-b border-sky-100/80 shadow-sm flex items-center justify-between px-6 z-20">
        <Link href="/" className="w-14 h-14 rounded-full bg-sky-50 flex items-center justify-center text-sky-600 hover:bg-sky-100 transition-colors tablet-button-press">
          <ArrowLeft className="w-8 h-8" />
        </Link>
        
        <div className="flex gap-4">
          {visibleModes.includes("communicate") && (
            <TabButton 
            active={activeMode === "communicate"} 
            onClick={() => void requestModeSwitch("communicate")}
            icon={<MessageSquare className="w-8 h-8" />}
            label="Talk"
            color="bg-primary text-primary-foreground"
          />
          )}
          {visibleModes.includes("prompts") && profile?.interfaceType !== 'simple' && (
            <TabButton 
              active={activeMode === "prompts"} 
              onClick={() => void requestModeSwitch("prompts")}
              icon={<Star className="w-8 h-8" />}
              label="Learn"
              color={hasAssessment && allowedActions.has("startPrompts") ? "bg-accent text-accent-foreground" : "bg-slate-400 text-white"}
            />
          )}
          {visibleModes.includes("games") && (
          <TabButton 
            active={activeMode === "games"} 
            onClick={() => void requestModeSwitch("games")}
            icon={<Gamepad2 className="w-8 h-8" />}
            label="Play"
            color={hasAssessment && allowedActions.has("startGames") ? "bg-secondary text-secondary-foreground" : "bg-slate-400 text-white"}
          />
          )}
        </div>
        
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
      </header>

      {/* Main Content Area */}
      <main className="flex-1 relative p-6">
        <AnimatePresence mode="wait">
          {activeMode === "communicate" && (
            <motion.div 
              key="communicate"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.2 }}
              className="h-full flex flex-col gap-5"
            >
              <div className="shrink-0 space-y-3 px-0.5">
                <BoardPicker
                  enabledBoardIds={enabledBoardIds}
                  activeBoardId={activeBoardId}
                  onChange={handleBoardChange}
                />
                {activeBoard && activeBoard.pages.length > 1 && (
                  <div className="flex gap-2">
                    {activeBoard.pages.map((page, index) => (
                      <button
                        key={page.label ?? index}
                        type="button"
                        onClick={() => setBoardPageIndex(index)}
                        className={`px-3.5 py-1.5 rounded-xl text-sm font-semibold border transition-colors ${
                          boardPageIndex === index
                            ? "bg-slate-800 text-white border-slate-800 shadow-sm"
                            : "bg-white border-slate-200 text-slate-700 hover:border-slate-300"
                        }`}
                      >
                        {page.label ?? `Page ${index + 1}`}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex-1 min-h-0 flex flex-col gap-3">
                {!activeBoard ? (
                  <div className="flex-1 flex items-center justify-center text-muted-foreground">
                    Choose a board to start talking.
                  </div>
                ) : activeBoard.layout === "pain-composer" ? (
                  <PainScaleComposer
                    board={activeBoard}
                    disabled={isBusy}
                    onCompose={(statement, parts) => void handlePainCompose(statement, parts)}
                  />
                ) : (
                  <div className="flex-1 min-h-0">
                    <BoardTileGrid
                      board={activeBoard}
                      pageIndex={boardPageIndex}
                      disabled={isBusy}
                      onTileTap={(tile) => void handleBoardHotspot(tile)}
                    />
                  </div>
                )}

                {(activeBoard?.layout === "spell" || activeBoard?.pages[boardPageIndex]?.label === "Alphabet") && (
                  <MessageBar
                    message={messageBuffer}
                    disabled={isBusy}
                    onClear={() => setMessageBuffer("")}
                    onSpeak={() => {
                      if (!messageBuffer.trim()) return;
                      void speakPhrase(messageBuffer.trim(), "messageBarSpeak");
                      tabletEvents.enqueue("communication_tap", {
                        boardId: activeBoard?.id ?? "alphabet",
                        tileId: "spelled-message",
                        text: messageBuffer.trim(),
                        kind: "phrase",
                      });
                      void createLog("communication", messageBuffer.trim());
                      notify("Message spoken", messageBuffer.trim());
                    }}
                  />
                )}
                {pronunciationReview && childId != null && (
                  <div className="mt-2">
                    <PronunciationFeedback
                      childId={childId}
                      displayText={pronunciationReview.displayText}
                      g2pTokens={pronunciationReview.g2pTokens}
                      onDismiss={() => setPronunciationReview(null)}
                      onSaved={() =>
                        toast({
                          title: "Pronunciation saved",
                          description: "AuXel will use your correction next time.",
                        })
                      }
                    />
                  </div>
                )}
              </div>
            <div                 className="mt-2 w-full max-w-4xl mx-auto px-1 shrink-0">
              <details className="rounded-2xl border border-border bg-white/90 px-4 py-2.5 shadow-[var(--shadow-premium)]">
                <summary className="cursor-pointer text-sm font-semibold text-foreground">
                  American Sign Language (ASL)
                </summary>
                <div className="mt-2 flex flex-wrap justify-center gap-2 pb-1">
                  {allowedActions.has("openAsl") && ASL_COMMON_SIGNS.slice(0, 12).map(({ label, signPath }) => (
                    <a
                      key={signPath}
                      href={`${ASL_DICTIONARY_BASE}/${signPath}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => tabletEvents.enqueue("asl_opened", { label, signPath })}
                      className="px-2.5 py-1.5 rounded-xl bg-muted/50 border border-border text-muted-foreground text-xs font-medium hover:bg-sky-50 hover:text-foreground hover:border-primary/25"
                    >
                      {label}
                    </a>
                  ))}
                </div>
              </details>
            </div>
          </motion.div>
          )}

          {activeMode === "prompts" && (
            <motion.div 
              key="prompts"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="h-full flex items-center justify-center"
            >
              {!hasAssessment ? (
                <div className="text-center glass-card p-12 rounded-3xl max-w-2xl w-full border-2 border-amber-200 bg-amber-50/50">
                  <Star className="w-20 h-20 text-slate-400 mx-auto mb-6" />
                  <h2 className="text-2xl font-display font-bold text-foreground mb-4">Lessons unlock after assessment</h2>
                  <p className="text-muted-foreground mb-2">
                    <strong className="font-semibold text-foreground">Talk works now.</strong> Learn and Play need a short skill assessment so lessons match your child.
                  </p>
                  <p className="text-sm text-muted-foreground mb-6">
                    Caregivers complete the assessment; taps on Talk still save to your dashboard.
                  </p>
                  <Link href="/assessment">
                    <button className="px-8 py-4 rounded-2xl font-semibold bg-sky-400 text-white shadow-md hover:bg-sky-500 transition-colors">
                      Go to Skill Assessment
                    </button>
                  </Link>
                </div>
              ) : (
              <div className="text-center glass-card p-12 rounded-3xl max-w-2xl w-full">
                <Star className="w-20 h-20 text-accent mx-auto mb-6" />
                <h2 className="text-4xl font-display font-bold text-foreground mb-4">Learning Time!</h2>
                <p className="text-sm text-muted-foreground mb-4">
                  Based on the skill assessment: complexity and domain focus from the spectrum.
                </p>

                {!lessonActive || !activePrompt ? (
                  <>
                    <p className="text-2xl text-muted-foreground mb-8">
                      {lessonPrompts.length
                        ? `There are ${lessonPrompts.length} lesson prompts ready to practice.`
                        : "Complete the Skill Assessment and apply to profile so Learn matches your child's level."}
                    </p>
                    <button
                      onClick={startLesson}
                      disabled={!lessonPrompts.length || isBusy || !allowedActions.has("startPrompts")}
                      className="px-12 py-6 text-2xl font-bold bg-accent text-white rounded-full shadow-xl shadow-accent/40 tablet-button-press hover:bg-emerald-500 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Start Lesson
                    </button>
                  </>
                ) : (
                  <div className="text-left">
                    <div className="flex items-center justify-between mb-6 text-sm font-semibold text-muted-foreground">
                      <span>Prompt {lessonIndex + 1} of {lessonPrompts.length}</span>
                      <span className="capitalize">{activePrompt.skillCategory}</span>
                    </div>
                    <p className="text-3xl font-display font-bold text-foreground mb-8 text-center">
                      {activePrompt.promptText}
                    </p>
                    <div className="grid grid-cols-1 gap-4 mb-8">
                      {getPromptOptions(activePrompt).map((option) => {
                        const isSelected = lessonFeedback?.selectedAnswer === option;
                        const isCorrect = option === activePrompt.expectedResponse;

                        return (
                          <button
                            key={option}
                            onClick={() => submitPromptAnswer(option)}
                            disabled={Boolean(lessonFeedback) || isBusy}
                            className={`rounded-2xl border px-6 py-5 text-left text-xl font-semibold transition-all ${
                              lessonFeedback
                                ? isCorrect
                                  ? "border-accent bg-accent/10 text-foreground"
                                  : isSelected
                                    ? "border-destructive bg-destructive/10 text-foreground"
                                    : "border-border bg-background text-muted-foreground"
                                : "border-border bg-background hover:border-accent hover:bg-accent/5"
                            } disabled:cursor-not-allowed`}
                          >
                            {option}
                          </button>
                        );
                      })}
                    </div>

                    {lessonFeedback && (
                      <div className="rounded-2xl bg-muted/40 px-6 py-5">
                        <div className="flex items-center gap-3 mb-3">
                          <CheckCircle2
                            className={`h-6 w-6 ${
                              lessonFeedback.isCorrect ? "text-accent" : "text-destructive"
                            }`}
                          />
                          <p className="text-xl font-display font-bold">
                            {lessonFeedback.isCorrect ? "Correct response" : "Let's review that one"}
                          </p>
                        </div>
                        <p className="text-muted-foreground mb-4">
                          Expected response: {activePrompt.expectedResponse}
                        </p>
                        <button
                          onClick={advanceLesson}
                          disabled={isBusy}
                          className="px-8 py-4 rounded-full bg-accent text-accent-foreground font-bold shadow-lg shadow-accent/20 hover:opacity-90 transition-opacity disabled:opacity-50"
                        >
                          {lessonIndex + 1 < lessonPrompts.length ? "Next Prompt" : "Finish Lesson"}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
              )}
            </motion.div>
          )}

          {activeMode === "games" && (
            <motion.div 
              key="games"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="h-full flex items-center justify-center"
            >
              {!hasAssessment ? (
                <div className="text-center glass-card p-12 rounded-3xl max-w-2xl w-full border-2 border-amber-200 bg-amber-50/50">
                  <Gamepad2 className="w-20 h-20 text-slate-400 mx-auto mb-6" />
                  <h2 className="text-2xl font-display font-bold text-foreground mb-4">Games unlock after assessment</h2>
                  <p className="text-muted-foreground mb-6">
                    Talk works now. Complete the skill assessment to unlock games matched to your child.
                  </p>
                  <Link href="/assessment">
                    <button className="px-8 py-4 rounded-2xl font-semibold bg-sky-400 text-white shadow-md hover:bg-sky-500 transition-colors">
                      Go to Skill Assessment
                    </button>
                  </Link>
                </div>
              ) : (
              <div className="text-center glass-card p-12 rounded-3xl max-w-2xl w-full border-secondary/50 shadow-secondary/20">
                <Gamepad2 className="w-20 h-20 text-secondary mx-auto mb-6" />
                <h2 className="text-4xl font-display font-bold text-foreground mb-4">Break Time</h2>
                <p className="text-sm text-muted-foreground mb-4">
                  Difficulty and rounds are set from the skill assessment (spectrum-based).
                </p>

                {!gameActive || !activeGameChallenge ? (
                  <>
                    <p className="text-2xl text-muted-foreground mb-8">
                      Practice matching situations to the right communication button.
                    </p>
                    <button
                      onClick={startGame}
                      disabled={isBusy || !allowedActions.has("startGames")}
                      className="px-12 py-6 text-2xl font-bold bg-secondary text-secondary-foreground rounded-full shadow-xl shadow-secondary/40 tablet-button-press hover:bg-yellow-400 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Play Game
                    </button>
                  </>
                ) : (
                  <div className="text-left">
                    <div className="flex items-center justify-between mb-6 text-sm font-semibold text-muted-foreground">
                      <span>Round {gameIndex + 1} of {activeGameChallenges.length}</span>
                      <span>Score {gameScore + (gameFeedback?.isCorrect ? 1 : 0)}</span>
                    </div>
                    <p className="text-3xl font-display font-bold text-foreground mb-8 text-center">
                      {activeGameChallenge.prompt}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8">
                      {communicationCards.map((card) => {
                        const isSelected = gameFeedback?.selectedIntent === card.intent;
                        const isCorrect = card.intent === activeGameChallenge.correctIntent;

                        return (
                          <button
                            key={card.intent}
                            onClick={() => submitGameAnswer(card.intent)}
                            disabled={Boolean(gameFeedback) || isBusy}
                            className={`rounded-2xl border px-5 py-5 text-left transition-all ${
                              gameFeedback
                                ? isCorrect
                                  ? "border-accent bg-accent/10"
                                  : isSelected
                                    ? "border-destructive bg-destructive/10"
                                    : "border-border bg-background"
                                : "border-border bg-background hover:border-secondary hover:bg-secondary/10"
                            } disabled:cursor-not-allowed`}
                          >
                            <div className="text-lg font-display font-bold">{card.label}</div>
                            <div className="text-sm text-muted-foreground">{card.message}</div>
                          </button>
                        );
                      })}
                    </div>

                    {gameFeedback && (
                      <div className="rounded-2xl bg-muted/40 px-6 py-5">
                        <div className="flex items-center gap-3 mb-3">
                          <Trophy
                            className={`h-6 w-6 ${
                              gameFeedback.isCorrect ? "text-secondary" : "text-destructive"
                            }`}
                          />
                          <p className="text-xl font-display font-bold">
                            {gameFeedback.isCorrect ? "You matched it" : "Not quite"}
                          </p>
                        </div>
                        <p className="text-muted-foreground mb-4">
                          Best answer: {
                            communicationCards.find(
                              (card) => card.intent === activeGameChallenge.correctIntent,
                            )?.label
                          }
                        </p>
                        <button
                          onClick={advanceGame}
                          disabled={isBusy}
                          className="px-8 py-4 rounded-full bg-secondary text-secondary-foreground font-bold shadow-lg shadow-secondary/20 hover:opacity-90 transition-opacity disabled:opacity-50"
                        >
                          {gameIndex + 1 < activeGameChallenges.length ? "Next Round" : "Finish Game"}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}

// Subcomponents

function TabButton({ active, onClick, icon, label, color }: { active: boolean, onClick: () => void, icon: React.ReactNode, label: string, color: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={`
        px-6 py-2 rounded-2xl flex items-center gap-3 transition-all duration-300 tablet-button-press
        ${active ? `${color} shadow-lg scale-105` : 'bg-muted text-muted-foreground hover:bg-card hover:shadow'}
      `}
    >
      {icon}
      <span className="font-display font-bold text-2xl hidden md:block">{label}</span>
    </button>
  );
}

