import { Link } from "wouter";
import { motion } from "framer-motion";
import { Star, CheckCircle2 } from "lucide-react";
import type { Prompt } from "@shared/schema";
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
  onStartLesson: () => void;
  onSubmitAnswer: (answer: string) => void;
  onAdvance: () => void;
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
  onStartLesson,
  onSubmitAnswer,
  onAdvance,
}: Props) {
  return (
    <motion.div
      key="prompts"
      {...modePanelMotion(reduceMotion, "slide")}
      className="h-full flex items-center justify-center"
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
