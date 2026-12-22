/**
 * Screens of the skill check v2 flow other than the question card (docs/assessment/SKILL_CHECK_V2.md "Flow").
 */
import { ArrowRight, Check, ClipboardList } from "lucide-react";
import { SKILL_CHECK_NOTE_MAX_CHARS } from "@shared/assessmentSchema";
import { ASSESSMENT_DOMAIN_KEYS, type AssessmentFixedDomainKey, type FixedFormItem } from "@shared/assessment/fixedForm";
import { AREA_COPY, ANSWER_OPTIONS, NOT_SURE, NOTES_PRIVACY_HINT } from "./skillCheckCopy";

export type Screen =
  | { kind: "area"; area: AssessmentFixedDomainKey; areaIndex: number }
  | { kind: "question"; item: FixedFormItem; areaIndex: number; questionNumber: number }
  | { kind: "notes"; area: AssessmentFixedDomainKey; areaIndex: number; isLast: boolean };

const AREA_COUNT = ASSESSMENT_DOMAIN_KEYS.length;

export const PRIMARY_BUTTON =
  "inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-primary px-8 py-3 font-semibold text-primary-foreground shadow-md transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60";

export function Progress({ screen, totalQuestions }: { screen: Screen; totalQuestions: number }) {
  const done = screen.kind === "question" ? screen.questionNumber - 1 : null;
  const areaLabel = `Area ${screen.areaIndex + 1} of ${AREA_COUNT}`;
  const area = AREA_COPY[ASSESSMENT_DOMAIN_KEYS[screen.areaIndex]!].title;
  const percent = totalQuestions === 0 ? 0 : Math.round(((done ?? 0) / totalQuestions) * 100);
  return (
    <div className="max-w-2xl mx-auto px-4 pb-3 space-y-2">
      <div className="flex justify-between gap-4 text-sm text-muted-foreground">
        <span>
          {area} · {areaLabel}
        </span>
        {screen.kind === "question" ? (
          <span>
            Question {screen.questionNumber} of {totalQuestions}
          </span>
        ) : null}
      </div>
      <div
        role="progressbar"
        aria-label="Skill check progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-2 rounded-full bg-muted overflow-hidden"
      >
        <div className="h-full bg-primary transition-[width] duration-300" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

export function Intro(props: {
  headingRef: React.Ref<HTMLHeadingElement>;
  childName: string;
  childOptions: ReadonlyArray<{ id: number; name: string }>;
  activeChildId: number | null | undefined;
  onChildChange: (id: number) => void;
  ageKnown: boolean;
  ready: boolean;
  onStart: () => void;
}) {
  return (
    <div className="space-y-8">
      <div className="text-center space-y-4">
        <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-primary/10">
          <ClipboardList aria-hidden="true" className="w-8 h-8 text-primary" />
        </div>
        <h1 ref={props.headingRef} tabIndex={-1} className="text-3xl font-display font-bold outline-none">
          Skill assessment
        </h1>
        <p className="text-lg leading-relaxed text-muted-foreground max-w-md mx-auto">
          Tell us what {props.childName} does in everyday life. It takes about 10 minutes, one question at a time.
        </p>
      </div>
      <label className="flex flex-col gap-2 rounded-2xl border bg-card p-5 shadow-sm text-base">
        <span className="font-medium">Which child is this about?</span>
        <select
          value={props.activeChildId ?? ""}
          onChange={(e) => props.onChildChange(Number(e.target.value))}
          className="h-12 rounded-xl border bg-background px-3 text-foreground"
          disabled={props.childOptions.length === 0}
        >
          {props.childOptions.length === 0 ? (
            <option value="">No child profiles</option>
          ) : (
            props.childOptions.map((child) => (
              <option key={child.id} value={child.id}>
                {child.name}
              </option>
            ))
          )}
        </select>
      </label>
      <section className="rounded-2xl border bg-card p-6 shadow-sm space-y-4">
        <h2 className="font-display text-xl font-semibold">How to answer</h2>
        <ul className="space-y-3 text-base leading-relaxed">
          {ANSWER_OPTIONS.map((o) => (
            <li key={o.value}>
              <strong>{o.label}:</strong> <span className="text-muted-foreground">{o.hint}.</span>
            </li>
          ))}
          <li>
            <strong>{NOT_SURE.label}:</strong> <span className="text-muted-foreground">{NOT_SURE.hint}</span>
          </li>
        </ul>
        <p className="text-base leading-relaxed text-muted-foreground">
          {props.ageKnown
            ? "We skip questions most children this age aren't expected to do yet."
            : "Add a date of birth to the child's profile and we'll skip questions most children that age aren't expected to do yet."}
        </p>
      </section>
      <div className="flex justify-center">
        <button type="button" onClick={props.onStart} disabled={!props.ready} className={PRIMARY_BUTTON}>
          Start questionnaire <ArrowRight aria-hidden="true" className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
}

export function AreaIntro({
  screen,
  headingRef,
  onStart,
}: {
  screen: Extract<Screen, { kind: "area" }>;
  headingRef: React.Ref<HTMLHeadingElement>;
  onStart: () => void;
}) {
  const copy = AREA_COPY[screen.area];
  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <p className="text-base font-medium text-primary">
          {screen.areaIndex === 0 ? "Let's begin" : `Nice work: ${screen.areaIndex} of ${AREA_COUNT} areas done`}
        </p>
        <h1 ref={headingRef} tabIndex={-1} className="text-3xl font-display font-bold outline-none">
          {copy.title}
        </h1>
        <p className="text-lg leading-relaxed text-muted-foreground">{copy.covers}</p>
      </div>
      <ol className="grid gap-2 sm:grid-cols-2" aria-label="Areas">
        {ASSESSMENT_DOMAIN_KEYS.map((key, i) => (
          <li
            key={key}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-base ${
              i === screen.areaIndex ? "bg-primary/10 font-semibold" : "text-muted-foreground"
            }`}
          >
            {i < screen.areaIndex ? (
              <Check aria-label="done" className="w-4 h-4 text-primary" />
            ) : (
              <span aria-hidden="true" className="w-4 text-center">
                {i + 1}
              </span>
            )}
            {AREA_COPY[key].title}
          </li>
        ))}
      </ol>
      <div className="flex justify-end">
        <button type="button" onClick={onStart} className={PRIMARY_BUTTON}>
          Start this area <ArrowRight aria-hidden="true" className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
}

export function AreaNotes(props: {
  screen: Extract<Screen, { kind: "notes" }>;
  headingRef: React.Ref<HTMLHeadingElement>;
  value: string;
  onChange: (value: string) => void;
  onContinue: () => void;
  submitting: boolean;
  error: string | null;
}) {
  const title = AREA_COPY[props.screen.area].title;
  const hintId = `notes-hint-${props.screen.area}`;
  return (
    <div className="space-y-6">
      <h1 ref={props.headingRef} tabIndex={-1} className="text-2xl font-display font-bold leading-snug outline-none">
        Anything to add about {title.toLowerCase()}?
      </h1>
      <label className="block space-y-2">
        <span className="text-base font-medium">Notes (optional)</span>
        <textarea
          value={props.value}
          maxLength={SKILL_CHECK_NOTE_MAX_CHARS}
          aria-describedby={hintId}
          onChange={(e) => props.onChange(e.target.value)}
          placeholder="For example: what helps, what's new, what's hard right now"
          rows={4}
          className="w-full min-h-[120px] rounded-xl border-2 border-border bg-background px-4 py-3 text-base leading-relaxed placeholder:text-muted-foreground focus:border-primary focus:outline-none resize-y"
        />
      </label>
      <p id={hintId} className="flex justify-between gap-4 text-sm text-muted-foreground">
        <span>{NOTES_PRIVACY_HINT}</span>
        <span>
          {props.value.length} / {SKILL_CHECK_NOTE_MAX_CHARS}
        </span>
      </p>
      {props.error ? (
        <p role="alert" className="text-base text-destructive">
          {props.error}
        </p>
      ) : null}
      <div className="flex justify-end">
        <button type="button" onClick={props.onContinue} disabled={props.submitting} className={PRIMARY_BUTTON}>
          {props.submitting ? "Saving…" : props.screen.isLast ? "See results" : "Continue"}
          <ArrowRight aria-hidden="true" className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
}
