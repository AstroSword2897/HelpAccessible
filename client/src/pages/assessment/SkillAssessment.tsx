import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { ArrowLeft, CheckCircle2, PartyPopper } from "lucide-react";
import { useSubmitSkillAssessment } from "@/hooks/use-skill-assessment";
import { useChildProfile, useUpdateChildProfile } from "@/hooks/use-child-profile";
import { useActiveChild } from "@/hooks/use-active-child";
import { useToast } from "@/hooks/use-toast";
import { AppLogoWordmark } from "@/components/AppLogo";
import { SkillCheckQuestion } from "@/components/assessment/SkillCheckQuestion";
import { SkillCheckResults } from "@/components/assessment/SkillCheckResults";
import {
  AreaIntro,
  AreaNotes,
  Intro,
  PRIMARY_BUTTON,
  Progress,
  type Screen,
} from "@/components/assessment/SkillCheckScreens";
import {
  NOT_ENOUGH_ANSWERS,
  NO_PROFILE,
  SAVE_FAILED,
  type SkillCheckAnswer,
} from "@/components/assessment/skillCheckCopy";
import type { AssessmentDomainScores } from "@shared/schema";
import { ageInMonths } from "@shared/assessment/age";
import {
  ASSESSMENT_DOMAIN_KEYS,
  FIXED_FORM_ITEMS,
  type FixedFormItem,
} from "@shared/assessment/fixedForm";
import { isItemAskedAtAge, scoreSkillCheck } from "@shared/assessment/deterministicScoring";

/** Skill check v2 flow: docs/assessment/SKILL_CHECK_V2.md "Flow". */
type SavedResult = { domainScores: AssessmentDomainScores; supportLevel: number; recommendedComplexity: number };

const AREA_COUNT = ASSESSMENT_DOMAIN_KEYS.length;

function buildScreens(items: readonly FixedFormItem[]): Screen[] {
  const screens: Screen[] = [];
  let questionNumber = 0;
  ASSESSMENT_DOMAIN_KEYS.forEach((area, areaIndex) => {
    screens.push({ kind: "area", area, areaIndex });
    for (const item of items.filter((i) => i.domain === area)) {
      questionNumber += 1;
      screens.push({ kind: "question", item, areaIndex, questionNumber });
    }
    screens.push({ kind: "notes", area, areaIndex, isLast: areaIndex === AREA_COUNT - 1 });
  });
  return screens;
}

function itemResponsesFrom(answers: Record<string, SkillCheckAnswer>) {
  // "Not sure" is never sent (docs/assessment/SKILL_CHECK_V2.md "Answer scale").
  return Object.entries(answers).flatMap(([itemCode, answer]) =>
    answer === "unsure" ? [] : [{ itemCode, response: answer }],
  );
}

export default function SkillAssessment() {
  const { children, activeChildId, activeChild, setActiveChildId } = useActiveChild();
  const { data: profile, isLoading: profileLoading } = useChildProfile(activeChildId);
  const { mutateAsync: submitAssessment, isPending: isSubmitting } = useSubmitSkillAssessment();
  const { mutate: updateProfile, isPending: isApplying } = useUpdateChildProfile();
  const { toast } = useToast();

  const [screens, setScreens] = useState<Screen[] | null>(null);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, SkillCheckAnswer>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedResult | null>(null);
  const [applied, setApplied] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const childName = activeChild?.name ?? profile?.name ?? "your child";
  const age = useMemo(() => ageInMonths(profile?.dateOfBirth ?? null, new Date()), [profile?.dateOfBirth]);
  const screen = screens?.[index];
  const totalQuestions = screens?.filter((s) => s.kind === "question").length ?? 0;

  // Each new screen starts at the top and its heading takes focus, so screen readers announce it.
  useEffect(() => {
    window.scrollTo(0, 0);
    const root = document.querySelector(".polka-root");
    if (root instanceof HTMLElement) root.scrollTop = 0;
    headingRef.current?.focus();
  }, [index, screens, saved]);

  const start = () => {
    // The question list is fixed when the check starts, from the age known then.
    setScreens(buildScreens(FIXED_FORM_ITEMS.filter((item) => isItemAskedAtAge(item, age))));
    setIndex(0);
    setAnswers({});
    setNotes({});
    setError(null);
    setSaved(null);
    setApplied(false);
  };

  const goBack = () => {
    setError(null);
    if (index === 0) setScreens(null);
    else setIndex(index - 1);
  };

  const answer = (item: FixedFormItem, value: SkillCheckAnswer) => {
    setAnswers((prev) => ({ ...prev, [item.itemCode]: value }));
    setIndex((i) => i + 1);
  };

  const finish = async () => {
    setError(null);
    const itemResponses = itemResponsesFrom(answers);
    const preview = scoreSkillCheck(itemResponses, age);
    if (preview.scoredDomains.length === 0) {
      setError(NOT_ENOUGH_ANSWERS);
      return;
    }
    if (!profile?.id) {
      setError(NO_PROFILE);
      return;
    }
    const freeResponseData = Object.fromEntries(Object.entries(notes).filter(([, v]) => v.trim() !== ""));
    try {
      const row = await submitAssessment({
        childId: profile.id,
        domainScores: preview.domainScores,
        supportLevel: preview.supportLevel,
        recommendedComplexity: preview.recommendedComplexity,
        itemResponses,
        ...(Object.keys(freeResponseData).length > 0 && { freeResponseData }),
      });
      // 2026-10-27: never say "complete" before the server has saved it; results show the saved row.
      setSaved({
        domainScores: row.domainScores as AssessmentDomainScores,
        supportLevel: row.supportLevel,
        recommendedComplexity: row.recommendedComplexity,
      });
    } catch {
      setError(SAVE_FAILED);
    }
  };

  const applyToProfile = () => {
    if (!saved || !profile?.id) return;
    updateProfile(
      { complexityLevel: saved.recommendedComplexity, childId: profile.id },
      {
        onSuccess: () => {
          setApplied(true);
          toast({ title: "Profile updated", description: "Tablet complexity set from the skill check." });
        },
        onError: (e) => toast({ title: "Error", description: e.message, variant: "destructive" }),
      },
    );
  };

  const answeredItems = (value: 2 | 3) =>
    FIXED_FORM_ITEMS.filter((item) => answers[item.itemCode] === value);

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-border bg-card/95 backdrop-blur-sm sticky top-0 z-10">
        <div className="max-w-2xl mx-auto px-4 py-4 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 text-foreground font-display font-bold">
            <AppLogoWordmark size="md" wordClassName="text-lg" />
          </Link>
          <span className="text-sm text-muted-foreground font-medium">Skill Assessment</span>
        </div>
        {screen && !saved ? <Progress screen={screen} totalQuestions={totalQuestions} /> : null}
      </header>

      <main className="flex-1 max-w-2xl w-full mx-auto px-4 py-8 sm:py-10">
        {saved ? (
          <div className="space-y-8">
            <div className="text-center space-y-3">
              <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-primary/10">
                <PartyPopper aria-hidden="true" className="w-8 h-8 text-primary" />
              </div>
              <h1 ref={headingRef} tabIndex={-1} className="text-3xl font-display font-bold outline-none">
                Setup questionnaire saved
              </h1>
              <p className="text-lg text-muted-foreground">Thank you. Here is what you told us about {childName}.</p>
            </div>
            <SkillCheckResults
              childName={childName}
              saved={saved}
              onTheirOwn={answeredItems(3)}
              withHelp={answeredItems(2)}
              appliedComplexity={profile?.complexityLevel}
              applying={isApplying}
            />
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <button type="button" onClick={applyToProfile} disabled={applied} className={PRIMARY_BUTTON}>
                <CheckCircle2 aria-hidden="true" className="w-5 h-5" />
                {applied ? "Applied to profile" : "Apply to profile"}
              </button>
              <Link
                href="/dashboard/config"
                className="inline-flex min-h-[48px] items-center justify-center rounded-2xl border-2 border-primary px-8 py-3 font-semibold text-primary hover:bg-primary/5"
              >
                Open configuration
              </Link>
              {/* #317: saved answers are corrected by retaking, so every item is recalculated together. */}
              <button
                type="button"
                onClick={start}
                className="inline-flex min-h-[48px] items-center justify-center rounded-2xl border-2 border-border px-8 py-3 font-semibold text-foreground hover:bg-muted"
              >
                Correct or retake answers
              </button>
            </div>
          </div>
        ) : !screens || !screen ? (
          <Intro
            headingRef={headingRef}
            childName={childName}
            childOptions={children}
            activeChildId={activeChildId}
            onChildChange={setActiveChildId}
            ageKnown={age != null}
            ready={!profileLoading}
            onStart={start}
          />
        ) : (
          <div className="space-y-8">
            <button
              type="button"
              onClick={goBack}
              className="inline-flex min-h-[44px] items-center gap-1 text-base text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft aria-hidden="true" className="w-4 h-4" /> Back
            </button>
            {screen.kind === "area" ? (
              <AreaIntro screen={screen} headingRef={headingRef} onStart={() => setIndex(index + 1)} />
            ) : screen.kind === "question" ? (
              <SkillCheckQuestion
                key={screen.item.itemCode}
                item={screen.item}
                answer={answers[screen.item.itemCode]}
                onAnswer={(value) => answer(screen.item, value)}
                headingRef={headingRef}
              />
            ) : (
              <AreaNotes
                screen={screen}
                headingRef={headingRef}
                value={notes[`${screen.area}-performance`] ?? ""}
                onChange={(value) => setNotes((prev) => ({ ...prev, [`${screen.area}-performance`]: value }))}
                onContinue={() => (screen.isLast ? void finish() : setIndex(index + 1))}
                submitting={isSubmitting}
                error={screen.isLast ? error : null}
              />
            )}
          </div>
        )}
      </main>
    </div>
  );
}
