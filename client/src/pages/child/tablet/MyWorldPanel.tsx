import { type CSSProperties, type ReactNode } from "react";
import { motion } from "framer-motion";
import type { AssessmentDomainScores, Prompt } from "@shared/schema";
import type { DomainId } from "@shared/learn-and-play";
import {
  DEFAULT_INSTRUCTIONAL_SUPPORT,
  type InstructionalSupport,
} from "@shared/instructional-safety/instructionalSupport";
import type { LearnLadderStep } from "@shared/instructional-safety/learnLadder";
import type { LearnerSupportAction } from "@shared/instructional-safety/learnerSupportActions";
import { supportLevelUi, type SupportLevelUi } from "@shared/adaptive/supportLevelUi";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { PlayCommShell } from "@/components/learn-and-play/play-comm/PlayCommShell";
import { SupportGridTakeover } from "@/components/learn-and-play/play-comm/SupportGridTakeover";
import { usePlayCommChrome } from "@/hooks/learn-and-play/usePlayCommChrome";
import { isLearnAndPlayUiEnabled } from "@/lib/learn-and-play/featureFlag";
import { LearnModePanel } from "./LearnModePanel";
import { PlayModePanel } from "./PlayModePanel";
import { modePanelMotion } from "./modeMotion";
import type { PromptFeedback } from "./types";
import "@/components/learn-and-play/learn-and-play.css";

type Props = {
  reduceMotion: boolean;
  childId: number;
  /** Galaxy section */
  canStartGames: boolean;
  domainScores?: AssessmentDomainScores | null;
  profileComplexity?: number | null;
  onDomainSelect?: (domainId: DomainId) => void;
  /** Lesson section — hidden entirely for `interfaceType: "simple"` profiles. */
  showLessons: boolean;
  hasAssessment: boolean;
  lessonActive: boolean;
  activePrompt: Prompt | undefined;
  lessonPrompts: Prompt[];
  lessonIndex: number;
  lessonFeedback: PromptFeedback | null;
  isBusy: boolean;
  canStartPrompts: boolean;
  maxSimultaneousChoices?: number;
  instructionalSupport?: InstructionalSupport;
  assistanceUi?: SupportLevelUi;
  onStartLesson: () => void;
  onSubmitAnswer: (answer: string) => void;
  onAdvance: () => void;
  onLadderSkip?: (step: LearnLadderStep) => void;
  onLearnerSupport?: (action: LearnerSupportAction, source: "learn" | "play") => void;
};

/**
 * My World — the merged Learn + Play surface.
 *
 * Mounts exactly one `PlayCommShell` and one `usePlayCommChrome`, and mounts it
 * whenever the Learn & Play UI flag is on. The shell is deliberately **not**
 * gated on `canStartGames`, `canStartPrompts`, or `composeOpen`, so the AAC
 * drawer and Fast Support tray stay present under every adaptive landscape that
 * keeps this surface visible (AAC_ALWAYS_AVAILABLE).
 *
 * Each section carries its own ErrorBoundary so a galaxy or lesson crash cannot
 * take the AAC drawer down with it.
 */
export function MyWorldPanel({
  reduceMotion,
  childId,
  canStartGames,
  domainScores = null,
  profileComplexity = null,
  onDomainSelect,
  showLessons,
  hasAssessment,
  lessonActive,
  activePrompt,
  lessonPrompts,
  lessonIndex,
  lessonFeedback,
  isBusy,
  canStartPrompts,
  maxSimultaneousChoices = 4,
  instructionalSupport = DEFAULT_INSTRUCTIONAL_SUPPORT,
  assistanceUi = supportLevelUi(2),
  onStartLesson,
  onSubmitAnswer,
  onAdvance,
  onLadderSkip,
  onLearnerSupport,
}: Props) {
  const lapEnabled = isLearnAndPlayUiEnabled();
  const chrome = usePlayCommChrome({
    childId,
    // AAC_ALWAYS_AVAILABLE: never gate the chrome on canStartGames/canStartPrompts.
    enabled: lapEnabled,
    composeOpenDefault: false,
    onLearnerSupport: (action) => onLearnerSupport?.(action, "play"),
    handleStopLocally: false,
  });

  const sections: ReactNode = (
    <div className="my-world-sections" data-testid="my-world-sections">
      <ErrorBoundary
        fallbackTitle="Play paused"
        fallbackDescription="Ask a grown-up for help. Talk still works for messages and safety."
      >
        <PlayModePanel
          reduceMotion={reduceMotion}
          childId={childId}
          canStartGames={canStartGames}
          domainScores={domainScores}
          profileComplexity={profileComplexity}
          onDomainSelect={onDomainSelect}
          onLearnerSupport={(action) => onLearnerSupport?.(action, "play")}
        />
      </ErrorBoundary>

      {showLessons ? (
        <ErrorBoundary
          fallbackTitle="Learn paused"
          fallbackDescription="Ask a grown-up for help. Talk still works for messages and safety."
        >
          <LearnModePanel
            reduceMotion={reduceMotion}
            hasAssessment={hasAssessment}
            lessonActive={lessonActive}
            activePrompt={activePrompt}
            lessonPrompts={lessonPrompts}
            lessonIndex={lessonIndex}
            lessonFeedback={lessonFeedback}
            isBusy={isBusy}
            canStartPrompts={canStartPrompts}
            maxSimultaneousChoices={maxSimultaneousChoices}
            instructionalSupport={instructionalSupport}
            assistanceUi={assistanceUi}
            onStartLesson={onStartLesson}
            onSubmitAnswer={onSubmitAnswer}
            onAdvance={onAdvance}
            onLearnerSupport={(action) => onLearnerSupport?.(action, "learn")}
            onLadderSkip={onLadderSkip}
          />
        </ErrorBoundary>
      ) : null}
    </div>
  );

  return (
    <motion.div
      key="world"
      {...modePanelMotion(reduceMotion, "slide")}
      className="h-full w-full overflow-auto"
      style={chrome.quiet.cssVars as CSSProperties | undefined}
      data-quiet={chrome.quiet.active ? "1" : "0"}
      data-testid="my-world-panel"
      data-adaptive-template={assistanceUi.template}
      data-prompting-level={assistanceUi.promptingLevel}
    >
      {lapEnabled ? (
        <PlayCommShell
          quietModeDelta={chrome.quiet.delta}
          composeSlot={chrome.composeSlot}
          aacShadowSlot={chrome.aacShadowSlot}
          helpMeSayMoreSlot={chrome.helpMeSayMoreSlot}
          onFastSupportAction={chrome.onFastSupportAction}
          onRepairAction={chrome.onRepairAction}
          onMoreWords={chrome.onMoreWords}
          liveMessage={chrome.liveMessage}
          supportTakeover={
            chrome.supportPlan?.activePlan ? (
              <SupportGridTakeover
                plan={chrome.supportPlan.activePlan}
                onSelect={(response) => chrome.onSupportGridSelect(response.id, response.label)}
                onClose={chrome.supportPlan.clearContext}
              />
            ) : undefined
          }
        >
          {sections}
        </PlayCommShell>
      ) : (
        sections
      )}
    </motion.div>
  );
}
