import { ANSWER_OPTIONS, NOT_SURE, type SkillCheckAnswer } from "./skillCheckCopy";
import type { FixedFormItem } from "@shared/assessment/fixedForm";

type Props = {
  item: FixedFormItem;
  answer: SkillCheckAnswer | undefined;
  onAnswer: (answer: SkillCheckAnswer) => void;
  headingRef: React.Ref<HTMLHeadingElement>;
};

/**
 * One question per screen. Answers are buttons with aria-pressed (not radios), so arrow keys can't change an answer
 * and choosing one moves on.
 */
export function SkillCheckQuestion({ item, answer, onAnswer, headingRef }: Props) {
  const exampleId = `example-${item.itemCode}`;
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <p className="text-base text-muted-foreground">Think about the past month.</p>
        <h1
          ref={headingRef}
          tabIndex={-1}
          aria-describedby={item.example ? exampleId : undefined}
          className="text-2xl font-display font-bold leading-snug text-foreground outline-none"
        >
          Does your child {item.text}
        </h1>
        {item.example ? (
          <p id={exampleId} className="text-base leading-relaxed text-muted-foreground">
            For example: {item.example}
          </p>
        ) : null}
      </div>

      <div className="grid gap-3" role="group" aria-label="Your answer">
        {ANSWER_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={answer === option.value}
            onClick={() => onAnswer(option.value)}
            className={`min-h-[56px] rounded-2xl border-2 px-5 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              answer === option.value
                ? "border-primary bg-primary/10"
                : "border-border bg-card hover:border-primary/60"
            }`}
          >
            <span className="block text-lg font-semibold text-foreground">{option.label}</span>
            <span className="block text-sm text-muted-foreground">{option.hint}</span>
          </button>
        ))}
        <button
          type="button"
          aria-pressed={answer === "unsure"}
          onClick={() => onAnswer("unsure")}
          className={`min-h-[44px] rounded-xl px-4 py-2 text-left text-base underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
            answer === "unsure" ? "font-semibold text-foreground" : "text-muted-foreground"
          }`}
        >
          {NOT_SURE.label}
          <span className="sr-only">: {NOT_SURE.hint}</span>
        </button>
      </div>
    </div>
  );
}
