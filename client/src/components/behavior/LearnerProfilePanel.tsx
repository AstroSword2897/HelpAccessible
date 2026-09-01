import { useEffect, useState } from "react";
import { REINFORCER_PRESETS } from "@shared/behavior/learnerProfileSchema";
import { isLearnerProfileComplete } from "@shared/behavior/learnerProfileSchema";
import { useLearnerProfile, useUpsertLearnerProfile } from "@/hooks/use-learner-profile";
import { useToast } from "@/hooks/use-toast";
import { Plus, X } from "lucide-react";

type StringListField =
  | "regulationStrategies"
  | "knownDifficultyContexts"
  | "availableSettings"
  | "highAversionTriggers";

type LearnerProfileForm = {
  reinforcerCategories: string[];
  regulationStrategies: string[];
  knownDifficultyContexts: string[];
  availableSettings: string[];
  highAversionTriggers: string[];
};

const EMPTY_FORM: LearnerProfileForm = {
  reinforcerCategories: [],
  regulationStrategies: [],
  knownDifficultyContexts: [],
  availableSettings: [],
  highAversionTriggers: [],
};

function TagListEditor(props: {
  label: string;
  hint?: string;
  values: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState("");
  return (
    <div>
      <label className="block text-sm font-medium mb-2">{props.label}</label>
      {props.hint ? <p className="text-xs text-muted-foreground mb-2">{props.hint}</p> : null}
      <div className="flex flex-wrap gap-2 mb-2">
        {props.values.map((v) => (
          <span
            key={v}
            className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-3 py-1 text-sm text-foreground"
          >
            {v}
            <button
              type="button"
              className="rounded-full p-0.5 hover:bg-primary/20"
              aria-label={`Remove ${v}`}
              onClick={() => props.onChange(props.values.filter((x) => x !== v))}
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
      </div>
      <div className="flex gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={props.placeholder ?? "Add item"}
          className="flex-1 rounded-xl border bg-background px-3 py-2 text-sm"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              const trimmed = draft.trim();
              if (trimmed && !props.values.includes(trimmed)) {
                props.onChange([...props.values, trimmed]);
                setDraft("");
              }
            }
          }}
        />
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-sm"
          onClick={() => {
            const trimmed = draft.trim();
            if (trimmed && !props.values.includes(trimmed)) {
              props.onChange([...props.values, trimmed]);
              setDraft("");
            }
          }}
        >
          <Plus className="h-4 w-4" aria-hidden />
          Add
        </button>
      </div>
    </div>
  );
}

export function LearnerProfilePanel({ childId }: { childId: number }) {
  const { data: saved, isLoading } = useLearnerProfile(childId);
  const { mutateAsync: saveProfile, isPending } = useUpsertLearnerProfile();
  const { toast } = useToast();
  const [form, setForm] = useState<LearnerProfileForm>(EMPTY_FORM);

  useEffect(() => {
    if (saved) {
      setForm({
        reinforcerCategories: saved.reinforcerCategories ?? [],
        regulationStrategies: saved.regulationStrategies ?? [],
        knownDifficultyContexts: saved.knownDifficultyContexts ?? [],
        availableSettings: saved.availableSettings ?? [],
        highAversionTriggers: saved.highAversionTriggers ?? [],
      });
    } else if (!isLoading) {
      setForm(EMPTY_FORM);
    }
  }, [saved, isLoading]);

  const complete = isLearnerProfileComplete(form);

  async function handleSave() {
    try {
      await saveProfile({ childId, ...form });
      toast({
        title: "Learner profile saved",
        description: complete
          ? "Personalized journey and behavior insights are unlocked."
          : "Add at least two reinforcer categories to fully unlock personalization.",
      });
    } catch (e) {
      toast({
        title: "Could not save learner profile",
        description: e instanceof Error ? e.message : "Try again.",
        variant: "destructive",
      });
    }
  }

  if (isLoading) {
    return <div className="text-sm text-muted-foreground">Loading learner profile…</div>;
  }

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        Reinforcers, regulation strategies, and triggers personalize the learner journey and behavior
        inference engine. Saving also refreshes the adaptive tablet contract from your configuration.
      </p>
      {!complete ? (
        <p className="rounded-xl border border-amber-200/80 bg-amber-50/50 px-4 py-3 text-sm text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-100">
          Add at least <strong>two reinforcer categories</strong> to clear the “Complete the learner
          profile” message on Overview.
        </p>
      ) : null}

      <div>
        <label className="block text-sm font-medium mb-2">Reinforcer categories</label>
        <p className="text-xs text-muted-foreground mb-2">
          Pick what motivates your child — used for function hypotheses and next-step suggestions.
        </p>
        <div className="flex flex-wrap gap-2 mb-3">
          {REINFORCER_PRESETS.map((preset) => {
            const selected = form.reinforcerCategories.includes(preset.value);
            return (
              <button
                key={preset.value}
                type="button"
                className={`rounded-full px-3 py-1.5 text-sm border transition-colors ${
                  selected
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-background border-border hover:border-primary/40"
                }`}
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    reinforcerCategories: selected
                      ? prev.reinforcerCategories.filter((v) => v !== preset.value)
                      : [...prev.reinforcerCategories, preset.value],
                  }))
                }
              >
                {preset.label}
              </button>
            );
          })}
        </div>
        <TagListEditor
          label="All reinforcers"
          values={form.reinforcerCategories}
          onChange={(reinforcerCategories) => setForm((prev) => ({ ...prev, reinforcerCategories }))}
          placeholder="category:label (e.g. tangible:stickers)"
        />
      </div>

      <TagListEditor
        label="Regulation strategies"
        hint="What helps your child recover (e.g. deep breaths, quiet corner)."
        values={form.regulationStrategies}
        onChange={(regulationStrategies) => setForm((prev) => ({ ...prev, regulationStrategies }))}
      />

      <TagListEditor
        label="High-aversion triggers"
        hint="Antecedents that often precede difficulty — matched against ABC patterns."
        values={form.highAversionTriggers}
        onChange={(highAversionTriggers) => setForm((prev) => ({ ...prev, highAversionTriggers }))}
      />

      <TagListEditor
        label="Known difficulty contexts"
        values={form.knownDifficultyContexts}
        onChange={(knownDifficultyContexts) => setForm((prev) => ({ ...prev, knownDifficultyContexts }))}
      />

      <TagListEditor
        label="Available settings for generalization"
        values={form.availableSettings}
        onChange={(availableSettings) => setForm((prev) => ({ ...prev, availableSettings }))}
        placeholder="e.g. kitchen, playground"
      />

      <button
        type="button"
        disabled={isPending}
        onClick={handleSave}
        className="px-4 py-2 rounded-xl bg-primary text-primary-foreground font-medium disabled:opacity-50"
      >
        {isPending ? "Saving…" : "Save learner profile"}
      </button>
    </div>
  );
}
