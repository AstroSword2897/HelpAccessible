import { Link } from "wouter";
import { motion } from "framer-motion";
import { Gamepad2, Trophy } from "lucide-react";
import { modePanelMotion } from "./modeMotion";
import type { CommunicationCard, CommunicationIntent, GameChallenge, GameFeedback } from "./types";

type Props = {
  reduceMotion: boolean;
  hasAssessment: boolean;
  gameActive: boolean;
  activeGameChallenge: GameChallenge | undefined;
  activeGameChallenges: GameChallenge[];
  gameIndex: number;
  gameScore: number;
  gameFeedback: GameFeedback | null;
  communicationCards: CommunicationCard[];
  isBusy: boolean;
  canStartGames: boolean;
  onStartGame: () => void;
  onSubmitAnswer: (intent: CommunicationIntent) => void;
  onAdvance: () => void;
};

export function PlayModePanel({
  reduceMotion,
  hasAssessment,
  gameActive,
  activeGameChallenge,
  activeGameChallenges,
  gameIndex,
  gameScore,
  gameFeedback,
  communicationCards,
  isBusy,
  canStartGames,
  onStartGame,
  onSubmitAnswer,
  onAdvance,
}: Props) {
  return (
    <motion.div
      key="games"
      {...modePanelMotion(reduceMotion, "slide")}
      className="h-full flex items-center justify-center"
    >
      {!hasAssessment ? (
        <div className="text-center glass-card p-12 rounded-3xl max-w-2xl w-full border-2 border-amber-200 bg-amber-50/50">
          <Gamepad2 className="w-20 h-20 text-slate-400 mx-auto mb-6" />
          <h2 className="text-2xl font-display font-bold text-foreground mb-4">
            Games unlock after assessment
          </h2>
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
                onClick={onStartGame}
                disabled={isBusy || !canStartGames}
                className="px-12 py-6 text-2xl font-bold bg-secondary text-secondary-foreground rounded-full shadow-xl shadow-secondary/40 tablet-button-press hover:bg-yellow-400 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Play Game
              </button>
            </>
          ) : (
            <div className="text-left">
              <div className="flex items-center justify-between mb-6 text-sm font-semibold text-muted-foreground">
                <span>
                  Round {gameIndex + 1} of {activeGameChallenges.length}
                </span>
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
                      onClick={() => onSubmitAnswer(card.intent)}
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
                    Best answer:{" "}
                    {
                      communicationCards.find(
                        (card) => card.intent === activeGameChallenge.correctIntent,
                      )?.label
                    }
                  </p>
                  <button
                    onClick={onAdvance}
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
  );
}
