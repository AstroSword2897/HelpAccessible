import { useEffect, useState } from "react";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { Star, CheckCircle2 } from "lucide-react";
import type { Prompt } from "@shared/schema";
import {
  DEFAULT_INSTRUCTIONAL_SUPPORT,
  type InstructionalSupport,
} from "@shared/instructional-safety/instructionalSupport";
import {
  nextLearnLadderStep,
  type LearnLadderStep,
} from "@shared/instructional-safety/learnLadder";
import type { LearnerSupportAction } from "@shared/instructional-safety/learnerSupportActions";
import {
  instructionalSupportForLevel,
  supportLevelUi,
  type SupportLevelUi,
} from "@shared/adaptive/supportLevelUi";
import { getPromptOptions } from "./constants";
import { modePanelMotion } from "./modeMotion";
import type { PromptFeedback } from "./types";

type Props = {
  reduceMotion: boolean;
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
  onLearnerSupport?: (action: LearnerSupportAction) => void;
  onLadderSkip?: (step: LearnLadderStep) => void;
};

export function LearnModePanel({
  reduceMotion,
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
  onLearnerSupport,
  onLadderSkip,
}: Props) {
  const [ladderStep, setLadderStep] = useState<LearnLadderStep>("wait");
  const [promptCount, setPromptCount] = useState(0);
  const effectiveInstructionalSupport = instructionalSupportForLevel(
    instructionalSupport,
    assistanceUi,
  );

  useEffect(() => {
    setLadderStep("wait");
    setPromptCount(0);
  }, [activePrompt?.id, lessonIndex, lessonActive]);

  useEffect(() => {
    if (!lessonActive || !activePrompt || lessonFeedback || ladderStep !== "wait") return;
    const waitMs = effectiveInstructionalSupport.waitTimeMsBeforePrompt;
    const timer = window.setTimeout(() => {
      advanceLadder("wait");
    }, waitMs);
    return () => window.clearTimeout(timer);
    // advanceLadder is stable enough via current step closure below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonActive, activePrompt?.id, lessonFeedback, ladderStep, effectiveInstructionalSupport.waitTimeMsBeforePrompt]);

  function advanceLadder(from: LearnLadderStep) {
    const nextCount = promptCount + 1;
    setPromptCount(nextCount);
    setLadderStep(nextLearnLadderStep(from, effectiveInstructionalSupport, nextCount));
  }

  function skipStep() {
    onLadderSkip?.(ladderStep);
    advanceLadder(ladderStep);
  }

  function requestHelp() {
    onLearnerSupport?.("help_requested");
    if (ladderStep === "wait") {
      advanceLadder("wait");
    }
  }

  const showWorkedExample =
    ladderStep === "show_worked_example" && effectiveInstructionalSupport.workedExamplesAllowed;

  return (
    <motion.div
      key="prompts"
      {...modePanelMotion(reduceMotion, "slide")}
      className="h-full flex items-center justify-center"
      data-adaptive-support-level={assistanceUi.level}
      data-adaptive-template={assistanceUi.template}
      data-prompting-level={assistanceUi.promptingLevel}
    >
      {!hasAssessment ? (
        <div className="text-center glass-card p-12 rounded-3xl max-w-2xl w-full border-2 border-amber-200 bg-amber-50/50">
          <Star className="w-20 h-20 text-slate-400 mx-auto mb-6" />
          <h2 className="text-2xl font-display font-bold text-foreground mb-4">
            Lessons unlock after assessment
          </h2>
          <p className="text-muted-foreground mb-2">
            <strong className="font-semibold text-foreground">Talk works now.</strong> Learn and Play
            need a short skill assessment so lessons match your child.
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
        <div className={`text-center glass-card rounded-3xl w-full ${
          assistanceUi.level === 3
            ? "p-8 max-w-xl"
            : assistanceUi.level === 2
              ? "p-10 max-w-2xl"
              : "p-12 max-w-4xl"
        }`}>
          <Star className="w-20 h-20 text-accent mx-auto mb-6" />
          <h2 className="text-4xl font-display font-bold text-foreground mb-4">Learning Time!</h2>
          <p className="text-sm text-muted-foreground mb-4">
            Based on the caregiver setup questionnaire: interface complexity and the selected learning focus.
          </p>

          {!lessonActive || !activePrompt ? (
            <>
              <p className="text-2xl text-muted-foreground mb-8">
                {lessonPrompts.length
                  ? `There are ${lessonPrompts.length} lesson prompts ready to practice.`
                  : "Complete the Skill Assessment and apply to profile so Learn matches your child's level."}
              </p>
              <button
                onClick={onStartLesson}
                disabled={!lessonPrompts.length || isBusy || !canStartPrompts}
                className="px-12 py-6 text-2xl font-bold bg-accent text-white rounded-full shadow-xl shadow-accent/40 tablet-button-press hover:bg-emerald-500 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Start Lesson
              </button>
            </>
          ) : (
            <div className="text-left">
              <div className="flex items-center justify-between mb-6 text-sm font-semibold text-muted-foreground">
                <span>
                  Prompt {lessonIndex + 1} of {lessonPrompts.length}
                </span>
                <span className="capitalize">{activePrompt.skillCategory}</span>
              </div>
              {assistanceUi.level === 3 && !lessonFeedback ? (
                <p className="mb-4 rounded-2xl bg-sky-50 px-4 py-3 text-center text-lg font-semibold text-sky-950">
                  Listen to the question, then choose one answer. You can ask for help anytime.
                </p>
              ) : assistanceUi.level === 2 && !lessonFeedback ? (
                <p className="mb-4 text-center text-sm font-medium text-muted-foreground">
                  Choose the answer that best matches the question.
                </p>
              ) : null}
              {onLearnerSupport ? (
                <div className="flex flex-wrap gap-3 mb-4">
                  <button
                    type="button"
                    onClick={() => onLearnerSupport("break_requested")}
                    disabled={isBusy}
                    className="px-4 py-2 rounded-xl bg-sky-100 text-sky-950 font-semibold"
                  >
                    Break
                  </button>
                  <button
                    type="button"
                    onClick={() => onLearnerSupport("stop_requested")}
                    disabled={isBusy}
                    className="px-4 py-2 rounded-xl bg-rose-100 text-rose-950 font-semibold"
                  >
                    Stop
                  </button>
                  <button
                    type="button"
                    onClick={requestHelp}
                    disabled={isBusy || Boolean(lessonFeedback)}
                    className="px-4 py-2 rounded-xl bg-amber-100 text-amber-950 font-semibold"
                  >
                    Help
                  </button>
                </div>
              ) : null}

              {ladderStep === "offer_hint" && !lessonFeedback ? (
                <div className="mb-4 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3">
                  <p className="font-semibold text-sky-950">Hint</p>
                  <p className="text-sm text-sky-900 mt-1">Look at the choices. One of them matches the prompt.</p>
                  <button type="button" className="mt-3 text-sm font-semibold underline" onClick={skipStep}>
                    Skip hint
                  </button>
                </div>
              ) : null}

              {showWorkedExample && !lessonFeedback ? (
                <div className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                  <p className="font-semibold text-emerald-950">Example</p>
                  <p className="text-sm text-emerald-900 mt-1">One matching answer is: {activePrompt.expectedResponse}</p>
                  <button type="button" className="mt-3 text-sm font-semibold underline" onClick={skipStep}>
                    Skip example
                  </button>
                </div>
              ) : null}

              {ladderStep === "independent_retry" && !lessonFeedback ? (
                <p className="mb-4 text-sm font-medium text-muted-foreground">Try this one on your own.</p>
              ) : null}

              {ladderStep === "reduce_complexity" && !lessonFeedback ? (
                <div className="mb-4 rounded-2xl border px-4 py-3">
                  <p className="font-semibold">Want a simpler activity?</p>
                  <div className="mt-3 flex gap-3">
                    <button
                      type="button"
                      className="px-4 py-2 rounded-xl bg-muted font-semibold"
                      onClick={() => onLearnerSupport?.("simpler_activity_requested")}
                    >
                      Simpler
                    </button>
                    <button type="button" className="px-4 py-2 rounded-xl font-semibold underline" onClick={skipStep}>
                      Skip
                    </button>
                  </div>
                </div>
              ) : null}

              {ladderStep === "learner_choice" && !lessonFeedback ? (
                <div className="mb-4 rounded-2xl border px-4 py-3">
                  <p className="font-semibold">What would help next?</p>
                  <div className="mt-3 flex flex-wrap gap-3">
                    <button
                      type="button"
                      className="px-4 py-2 rounded-xl bg-sky-100 font-semibold"
                      onClick={() => onLearnerSupport?.("break_requested")}
                    >
                      Break
                    </button>
                    <button
                      type="button"
                      className="px-4 py-2 rounded-xl bg-muted font-semibold"
                      onClick={() => onLearnerSupport?.("different_activity_requested")}
                    >
                      Different
                    </button>
                    <button
                      type="button"
                      className="px-4 py-2 rounded-xl bg-muted font-semibold"
                      onClick={() => onLearnerSupport?.("simpler_activity_requested")}
                    >
                      Simpler
                    </button>
                    <button
                      type="button"
                      className="px-4 py-2 rounded-xl bg-rose-100 font-semibold"
                      onClick={() => onLearnerSupport?.("stop_requested")}
                    >
                      Stop
                    </button>
                  </div>
                </div>
              ) : null}

              <p className="text-3xl font-display font-bold text-foreground mb-8 text-center">
                {activePrompt.promptText}
              </p>
              <div className={`grid gap-4 mb-8 ${assistanceUi.level === 1 ? "md:grid-cols-2" : "grid-cols-1"}`}>
                {getPromptOptions(activePrompt, maxSimultaneousChoices).map((option) => {
                  const isSelected = lessonFeedback?.selectedAnswer === option;
                  const isCorrect = option === activePrompt.expectedResponse;

                  return (
                    <button
                      key={option}
                      onClick={() => onSubmitAnswer(option)}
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
                        lessonFeedback.isCorrect ? "text-emerald-700" : "text-destructive"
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
                    onClick={onAdvance}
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
  );
}
