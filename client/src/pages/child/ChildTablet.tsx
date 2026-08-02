import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { AnimatePresence } from "framer-motion";
import { Gamepad2, MessageSquare, ArrowLeft, Star } from "lucide-react";
import { useCreateSessionLog } from "@/hooks/use-session-logs";
import { useChildProfile, useUpdateChildProfile } from "@/hooks/use-child-profile";
import { usePrompts } from "@/hooks/use-prompts";
import { useSkillAssessment } from "@/hooks/use-skill-assessment";
import { useActiveChild } from "@/hooks/use-active-child";
import { useToast } from "@/hooks/use-toast";
import { useAdaptiveUiContract, useApplyAdaptiveEvent } from "@/hooks/use-adaptive-state";
import { useTabletEvents } from "@/hooks/use-tablet-events";
import { useChildSafetySignal } from "@/hooks/use-child-safety-signal";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { AvatarPicker } from "@/components/child/AvatarPicker";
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
import { activeBoardStorageKey, GAME_CHALLENGES } from "./tablet/constants";
import { TabButton } from "./tablet/TabButton";
import { TabletLiveRegion } from "./tablet/TabletLiveRegion";
import { TalkModePanel } from "./tablet/TalkModePanel";
import { LearnModePanel } from "./tablet/LearnModePanel";
import { PlayModePanel } from "./tablet/PlayModePanel";
import type {
  CommunicationIntent,
  GameFeedback,
  PromptFeedback,
  TabletMode,
} from "./tablet/types";

export default function ChildTablet() {
  const reduceMotion = usePrefersReducedMotion();
  const [liveMessage, setLiveMessage] = useState("");
  const [activeMode, setActiveMode] = useState<TabletMode>("communicate");
  const [pendingModeSwitch, setPendingModeSwitch] = useState<TabletMode | null>(null);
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
    if (domainScores && filtered.length > 0) {
      const scoreFor = (cat: string) =>
        (domainScores as Record<string, number | undefined>)[cat] ?? 2;
      return [...filtered].sort((a, b) => scoreFor(a.skillCategory) - scoreFor(b.skillCategory));
    }
    return filtered;
  }, [prompts, effectiveComplexity, domainScores]);

  const activePrompt = lessonPrompts[lessonIndex];
  const roundCount = Math.min(GAME_CHALLENGES.length, Math.max(2, effectiveComplexity));
  const activeGameChallenges = GAME_CHALLENGES.slice(0, roundCount);
  const activeGameChallenge = activeGameChallenges[gameIndex];

  useEffect(() => {
    if (visibleModes.includes(activeMode)) return;
    setActiveMode((visibleModes[0] as TabletMode) ?? "communicate");
  }, [activeMode, visibleModes]);

  async function emitAdaptiveEvent(
    event:
      | { eventType: "COMMUNICATION_SUCCEEDED"; payload: { modality: "aac" | "voice" } }
      | { eventType: "VOICE_PLAYBACK_REQUESTED"; payload: { provider: "browser" | "server" } }
      | { eventType: "PROMPT_STARTED"; payload: { promptKind: "lesson" | "assessment" } }
      | { eventType: "PROMPT_COMPLETED"; payload: { correct: boolean; responseTimeMs: number } }
      | { eventType: "GAME_STARTED"; payload: {} }
      | { eventType: "GAME_COMPLETED"; payload: { correct: boolean; responseTimeMs?: number } }
      | { eventType: "MODE_SWITCH_REQUESTED"; payload: { mode: TabletMode } }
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
      // Adaptive updates should not block the tablet.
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

  function announce(message: string) {
    setLiveMessage(message);
  }

  function notify(title: string, description: string) {
    announce(`${title}. ${description}`);
    if (!showFeedback) return;
    toast({ title, description, duration: 2000 });
  }

  async function speakPhrase(text: string, uiActionId: string) {
    if (!text.trim() || !soundPrefOn || !allowedActions.has("playVoice")) return;
    announce(`Speaking: ${text}`);
    await speakCommunicationPhrase(text, voiceTtsMode, {
      childId: childId ?? undefined,
      uiActionId,
      emotion: voiceDefaultTone,
      onPrepared: (info) => {
        if (
          childId != null &&
          (info.g2pTokens.length > 0 ||
            info.displayText.trim().split(/\s+/).some((w) => w.length > 8))
        ) {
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
          /* browser speech unsupported */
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

  async function requestModeSwitch(nextMode: TabletMode) {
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
    announce("Lesson started");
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
    });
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
    if (!activePrompt) return;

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
    announce("Game started");
  }

  async function submitGameAnswer(selectedIntent: CommunicationIntent) {
    if (!activeGameChallenge || gameFeedback) return;

    const isCorrect = selectedIntent === activeGameChallenge.correctIntent;
    const responseTimeMs = gameStartedAt ? Date.now() - gameStartedAt : undefined;

    setGameFeedback({ isCorrect, selectedIntent });
    if (isCorrect) setGameScore((current) => current + 1);

    tabletEvents.enqueue("game_completed", {
      prompt: activeGameChallenge.prompt,
      selectedIntent,
      expectedIntent: activeGameChallenge.correctIntent,
      isCorrect,
      responseTimeMs: responseTimeMs ?? null,
    });
    await createLog("game_response", `${activeGameChallenge.prompt} -> ${selectedIntent}`, {
      isCorrect,
      responseTimeMs,
    });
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

  if (!profile) {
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
    <div className="child-tablet-surface h-screen w-screen overflow-hidden flex flex-col text-foreground">
      <TabletLiveRegion message={liveMessage} />
      <header className="h-20 bg-white/85 backdrop-blur-md border-b border-sky-100/80 shadow-sm flex items-center justify-between px-6 z-20">
        <Link
          href="/"
          className="w-14 h-14 rounded-full bg-sky-50 flex items-center justify-center text-sky-600 hover:bg-sky-100 transition-colors tablet-button-press"
        >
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
          {visibleModes.includes("prompts") && profile?.interfaceType !== "simple" && (
            <TabButton
              active={activeMode === "prompts"}
              onClick={() => void requestModeSwitch("prompts")}
              icon={<Star className="w-8 h-8" />}
              label="Learn"
              color={
                hasAssessment && allowedActions.has("startPrompts")
                  ? "bg-accent text-accent-foreground"
                  : "bg-slate-400 text-white"
              }
            />
          )}
          {visibleModes.includes("games") && (
            <TabButton
              active={activeMode === "games"}
              onClick={() => void requestModeSwitch("games")}
              icon={<Gamepad2 className="w-8 h-8" />}
              label="Play"
              color={
                hasAssessment && allowedActions.has("startGames")
                  ? "bg-secondary text-secondary-foreground"
                  : "bg-slate-400 text-white"
              }
            />
          )}
        </div>

        <div className="flex items-center gap-3">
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

      <main className="flex-1 relative p-6">
        <AnimatePresence mode="wait">
          {activeMode === "communicate" && (
            <TalkModePanel
              reduceMotion={reduceMotion}
              enabledBoardIds={enabledBoardIds}
              activeBoardId={activeBoardId}
              activeBoard={activeBoard}
              boardPageIndex={boardPageIndex}
              messageBuffer={messageBuffer}
              isBusy={isBusy}
              allowedOpenAsl={allowedActions.has("openAsl")}
              childId={childId}
              pronunciationReview={pronunciationReview}
              onBoardChange={handleBoardChange}
              onPageChange={setBoardPageIndex}
              onTileTap={(tile) => void handleBoardHotspot(tile)}
              onPainCompose={(statement, parts) => void handlePainCompose(statement, parts)}
              onClearMessage={() => setMessageBuffer("")}
              onSpeakMessage={() => {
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
              onAslOpened={(label, signPath) =>
                tabletEvents.enqueue("asl_opened", { label, signPath })
              }
              onPronunciationDismiss={() => setPronunciationReview(null)}
              onPronunciationSaved={() =>
                toast({
                  title: "Pronunciation saved",
                  description: "AuXel will use your correction next time.",
                })
              }
            />
          )}

          {activeMode === "prompts" && (
            <LearnModePanel
              reduceMotion={reduceMotion}
              hasAssessment={hasAssessment}
              lessonActive={lessonActive}
              activePrompt={activePrompt}
              lessonPrompts={lessonPrompts}
              lessonIndex={lessonIndex}
              lessonFeedback={lessonFeedback}
              isBusy={isBusy}
              canStartPrompts={allowedActions.has("startPrompts")}
              onStartLesson={() => void startLesson()}
              onSubmitAnswer={(answer) => void submitPromptAnswer(answer)}
              onAdvance={() => void advanceLesson()}
            />
          )}

          {activeMode === "games" && (
            <PlayModePanel
              reduceMotion={reduceMotion}
              hasAssessment={hasAssessment}
              gameActive={gameActive}
              activeGameChallenge={activeGameChallenge}
              activeGameChallenges={activeGameChallenges}
              gameIndex={gameIndex}
              gameScore={gameScore}
              gameFeedback={gameFeedback}
              communicationCards={communicationCards}
              isBusy={isBusy}
              canStartGames={allowedActions.has("startGames")}
              onStartGame={() => void startGame()}
              onSubmitAnswer={(intent) => void submitGameAnswer(intent)}
              onAdvance={() => void advanceGame()}
            />
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}
