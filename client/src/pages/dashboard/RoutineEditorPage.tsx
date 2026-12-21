import { useEffect, useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import {
  DOMAINS,
  isDomainId,
  nextTargetLevel,
  type ComplexityLevel,
  type DomainId,
  type LapThemeId,
} from "@shared/learn-and-play";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { trackLapEvent } from "@/lib/learn-and-play/analytics";
import { useActiveChild } from "@/hooks/use-active-child";
import { useResolvedLapTheme } from "@/hooks/learn-and-play/useResolvedLapTheme";

export interface RoutineStep {
  id: string;
  text: string;
  imageUrl: string;
}

export default function RoutineEditorPage() {
  const search = useSearch();
  const [, setLocation] = useLocation();
  const { activeChildId } = useActiveChild();
  const themeQuery = useResolvedLapTheme(activeChildId);
  const domainParam = new URLSearchParams(search).get("domain");
  const domainId: DomainId = domainParam && isDomainId(domainParam) ? domainParam : "daily_living";

  const defaultTarget = useMemo(() => nextTargetLevel(1 as ComplexityLevel, 1 as ComplexityLevel), []);

  const [name, setName] = useState(`${DOMAINS[domainId].label} routine`);
  const [targetComplexity, setTargetComplexity] = useState<ComplexityLevel>(defaultTarget);
  const [themeId, setThemeId] = useState<LapThemeId>("train_station");
  const [steps, setSteps] = useState<RoutineStep[]>([
    { id: "1", text: "First", imageUrl: `/assets/themes/train_station/steps/1.svg` },
    { id: "2", text: "Then", imageUrl: `/assets/themes/train_station/steps/2.svg` },
  ]);
  const [prefilled, setPrefilled] = useState(false);

  useEffect(() => {
    if (prefilled) return;
    if (themeQuery.status !== "ready" || !themeQuery.data) return;
    const id = themeQuery.data.themeId;
    setThemeId(id);
    setSteps((prev) =>
      prev.map((s, i) => ({
        ...s,
        imageUrl: `/assets/themes/${id}/steps/${i + 1}.svg`,
      })),
    );
    setPrefilled(true);
  }, [themeQuery.status, themeQuery.data, prefilled]);

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-3xl space-y-4 p-4">
        <h1 className="text-2xl font-semibold">Routine builder</h1>
        <p className="max-w-prose type-support">
          The starting level is the next step up for your child (level {defaultTarget}), not only what they already do on
          their own. Theme pictures you apply here change this routine only, not your child’s theme everywhere.
        </p>
        <label className="block text-sm">
          Name
          <input
            className="mt-1 w-full rounded border px-2 py-1"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="block text-sm">
          Target complexity
          <input
            type="number"
            min={1}
            max={5}
            className="mt-1 w-24 rounded border px-2 py-1"
            value={targetComplexity}
            onChange={(e) => setTargetComplexity(Number(e.target.value) as ComplexityLevel)}
          />
        </label>
        <button
          type="button"
          className="rounded border px-3 py-1.5 text-sm"
          onClick={() => {
            const id =
              themeQuery.status === "ready" && themeQuery.data
                ? themeQuery.data.themeId
                : themeId;
            setThemeId(id);
            setSteps((prev) =>
              prev.map((s, i) => ({
                ...s,
                imageUrl: `/assets/themes/${id}/steps/${i + 1}.svg`,
              })),
            );
          }}
        >
          Apply current theme images
        </button>
        <ul className="space-y-2">
          {steps.map((step, index) => (
            <li key={step.id} className="flex items-center gap-3 rounded border p-2">
              <img src={step.imageUrl} alt="" width={48} height={48} className="rounded bg-slate-100" />
              <input
                className="flex-1 rounded border px-2 py-1 text-sm"
                value={step.text}
                onChange={(e) => {
                  const text = e.target.value;
                  setSteps((prev) => prev.map((s, i) => (i === index ? { ...s, text } : s)));
                }}
              />
            </li>
          ))}
        </ul>
        <div className="rounded border border-dashed p-3">
          <h2 className="text-sm font-medium">Learner preview</h2>
          <p className="type-detail">
            {name} · L{targetComplexity} · theme {themeId}
          </p>
          <ol className="mt-2 list-decimal pl-5 text-sm">
            {steps.map((s) => (
              <li key={s.id}>{s.text || "(image only)"}</li>
            ))}
          </ol>
        </div>
        <button
          type="button"
          className="rounded bg-emerald-600 px-3 py-2 text-sm text-white"
          onClick={() => {
            const payload = encodeURIComponent(
              JSON.stringify({ name, targetComplexity, themeId, steps, domainId }),
            );
            setLocation(`/play/routine?data=${payload}`);
          }}
        >
          Launch for learner
        </button>
        <button
          type="button"
          className="ml-2 text-sm underline"
          onClick={() => trackLapEvent("routine_completed", { preview: true })}
        >
          Mark draft complete (analytics)
        </button>
      </div>
    </DashboardLayout>
  );
}
