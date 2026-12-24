import { CheckCircle2, Sparkles, Sprout } from "lucide-react";
import { MedicalNotice } from "@/components/legal/MedicalNotice";
import { AppliedSetting } from "@/components/assessment/AppliedSetting";
import { ASSESSMENT_RESULT_SOURCE, SUPPORT_LEVEL_COPY } from "@/lib/supportLevelCopy";
import { ASSESSMENT_DOMAIN_KEYS, type FixedFormItem } from "@shared/assessment/fixedForm";
import type { AssessmentDomainScores } from "@shared/schema";
import { AREA_COPY, areaResultWords } from "./skillCheckCopy";

/** Strengths and growing skills shown on the results page, each list capped so the page stays readable. */
const MAX_LISTED = 6;

type Props = {
  childName: string;
  saved: { domainScores: AssessmentDomainScores; supportLevel: number; recommendedComplexity: number };
  onTheirOwn: readonly FixedFormItem[];
  withHelp: readonly FixedFormItem[];
  appliedComplexity: number | null | undefined;
  applying: boolean;
};

function SkillList({ title, icon, items }: { title: string; icon: React.ReactNode; items: readonly FixedFormItem[] }) {
  if (items.length === 0) return null;
  return (
    <section className="rounded-2xl border bg-card p-6 shadow-sm">
      <h2 className="mb-4 flex items-center gap-2 font-display text-xl font-semibold">
        {icon}
        {title}
      </h2>
      <ul className="space-y-3 text-base leading-relaxed">
        {items.slice(0, MAX_LISTED).map((item) => (
          <li key={item.itemCode} className="flex gap-2">
            <span aria-hidden="true" className="text-primary">•</span>
            <span>{item.text.replace(/\?$/, "")}</span>
          </li>
        ))}
      </ul>
      {items.length > MAX_LISTED ? (
        <p className="mt-3 text-sm text-muted-foreground">and {items.length - MAX_LISTED} more</p>
      ) : null}
    </section>
  );
}

/** Strengths first, then growing skills, each area in words, then the support level from the saved row. */
export function SkillCheckResults({ childName, saved, onTheirOwn, withHelp, appliedComplexity, applying }: Props) {
  const levelInfo = SUPPORT_LEVEL_COPY[saved.supportLevel as 1 | 2 | 3];
  return (
    <div className="space-y-6">
      <SkillList
        title={`What ${childName} does on their own`}
        icon={<Sparkles aria-hidden="true" className="h-5 w-5 text-primary" />}
        items={onTheirOwn}
      />
      <SkillList
        title={`Skills ${childName} is building with help`}
        icon={<Sprout aria-hidden="true" className="h-5 w-5 text-primary" />}
        items={withHelp}
      />
      <section className="rounded-2xl border bg-card p-6 shadow-sm">
        <h2 className="mb-4 font-display text-xl font-semibold">Areas at a glance</h2>
        <dl className="grid gap-3 sm:grid-cols-2">
          {ASSESSMENT_DOMAIN_KEYS.map((key) => (
            <div key={key} className="rounded-xl bg-muted/50 px-4 py-3">
              <dt className="font-medium">{AREA_COPY[key].title}</dt>
              <dd className="text-base text-muted-foreground">{areaResultWords(saved.domainScores[key])}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="rounded-2xl border bg-card p-6 shadow-sm">
        <p className="mb-3 text-sm text-muted-foreground">{ASSESSMENT_RESULT_SOURCE}</p>
        <h2 className="mb-2 flex items-center gap-2 font-display text-xl font-semibold">
          <CheckCircle2 aria-hidden="true" className="h-5 w-5 text-primary" />
          {levelInfo?.title}
        </h2>
        <p className="mb-4 text-base leading-relaxed text-muted-foreground">{levelInfo?.description}</p>
        <p className="mb-4 text-base leading-relaxed text-muted-foreground">
          This describes what you see at home. Share it with your child's therapist or doctor; it is not a diagnosis.
        </p>
        <div className="mb-3">
          <MedicalNotice variant="component" component="assessment" />
        </div>
        <AppliedSetting recommended={saved.recommendedComplexity} applied={appliedComplexity} applying={applying} />
      </section>
    </div>
  );
}
