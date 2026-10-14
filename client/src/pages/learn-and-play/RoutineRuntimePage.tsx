import { useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { z } from "zod";
import {
  coerceLapThemeId,
  type ComplexityLevel,
  type DomainId,
  type LapThemeId,
} from "@shared/learn-and-play";
import { PlayLayout } from "@/components/learn-and-play/PlayLayout";
import { ThemeEngine } from "@/components/learn-and-play/ThemeEngine";
import { useActiveChild } from "@/hooks/use-active-child";
import { trackLapEvent } from "@/lib/learn-and-play/analytics";
import "@/components/learn-and-play/learn-and-play.css";

interface RoutinePayload {
  name: string;
  targetComplexity: ComplexityLevel;
  themeId: LapThemeId | string;
  domainId: DomainId;
  steps: Array<{ id: string; text: string; imageUrl: string }>;
}

/**
 * What the screen needs to show a routine: a name and at least one step with text. The payload
 * comes from the URL, so anything else (an empty object, no steps) is "Missing routine", never a
 * blank screen. Fields the screen doesn't read are passed through unchecked.
 */
const routinePayloadSchema = z
  .object({
    name: z.string(),
    themeId: z.string().optional().default(""),
    steps: z
      .array(
        z.object({
          id: z.string().min(1),
          text: z.string().trim().min(1),
          imageUrl: z.string().optional().default(""),
        }),
      )
      .min(1),
  })
  .passthrough();

function parseRoutinePayload(raw: string): RoutinePayload | null {
  try {
    const parsed = routinePayloadSchema.safeParse(JSON.parse(decodeURIComponent(raw)));
    return parsed.success ? (parsed.data as unknown as RoutinePayload) : null;
  } catch {
    return null;
  }
}

/**
 * Playtime routine player (kept on the dev line; V1's routine panel is separate work).
 * Intended function: show one routine step at a time from the URL payload; Next advances only
 * on a tap, and Finish ends the routine and returns to /play.
 * Overall (V1-2): the screen observes nothing about how the child did a step — no correctness,
 * help level or timing — so it must record nothing that claims to. Finishing writes no skill
 * trials, no stars and no star-ledger entries; only the non-clinical `routine_completed`
 * analytics event (a development-only console shim today).
 */
export default function RoutineRuntimePage() {
  const { activeChildId } = useActiveChild();
  const search = useSearch();
  const [, setLocation] = useLocation();
  const [stepIndex, setStepIndex] = useState(0);

  const payload = useMemo(() => {
    const raw = new URLSearchParams(search).get("data");
    return raw ? parseRoutinePayload(raw) : null;
  }, [search]);

  if (!activeChildId || !payload) {
    return (
      <PlayLayout>
        <p>Missing routine.</p>
        <button type="button" onClick={() => setLocation("/play")}>
          Home
        </button>
      </PlayLayout>
    );
  }

  const step = payload.steps[stepIndex];
  const theme: LapThemeId = coerceLapThemeId(payload.themeId);

  return (
    <PlayLayout>
      <h1 className="text-xl font-semibold">{payload.name}</h1>
      <ThemeEngine theme={theme}>
        {step ? (
          <div className="text-center">
            <img src={step.imageUrl} alt="" className="mx-auto mb-3 h-32 w-32 rounded bg-white/20" />
            <p className="text-lg">{step.text}</p>
            <button
              type="button"
              className="mt-4 rounded bg-emerald-500 px-4 py-2 text-slate-950"
              onClick={() => {
                if (stepIndex < payload.steps.length - 1) {
                  setStepIndex((i) => i + 1);
                  return;
                }
                // Finishing a routine is not evidence of skill, independence or correctness:
                // no skill trials, no stars (V1-2). This replaces a per-step trial write
                // (correct: true, INDEPENDENT, 0 ms latency) and a star award that fed the
                // domain levels, world unlocks and Playtime star totals with unobserved data.
                trackLapEvent("routine_completed", { routineSessionId: crypto.randomUUID() });
                setLocation("/play");
              }}
            >
              {stepIndex < payload.steps.length - 1 ? "Next" : "Finish"}
            </button>
          </div>
        ) : null}
      </ThemeEngine>
    </PlayLayout>
  );
}
