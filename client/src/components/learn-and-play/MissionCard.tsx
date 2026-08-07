interface MissionCardProps {
  title: string;
  target: string;
  steps: string[];
  estimatedMinutes: number;
  interestHook?: string;
  onStart?: () => void;
  onConvertToRoutine?: () => void;
}

export function MissionCard({
  title,
  target,
  steps,
  estimatedMinutes,
  interestHook,
  onStart,
  onConvertToRoutine,
}: MissionCardProps) {
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <h3 className="text-lg font-semibold text-slate-900">{title}</h3>
      <p className="text-sm text-slate-600">{target}</p>
      {interestHook ? <p className="mt-1 text-xs text-amber-700">Interest: {interestHook}</p> : null}
      <ol className="mt-2 list-decimal pl-5 text-sm text-slate-700">
        {steps.slice(0, 3).map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <p className="mt-2 text-xs text-slate-500">~{estimatedMinutes} min</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {onStart ? (
          <button type="button" className="rounded bg-emerald-600 px-3 py-1.5 text-sm text-white" onClick={onStart}>
            Start
          </button>
        ) : null}
        {onConvertToRoutine ? (
          <button
            type="button"
            className="rounded border border-slate-300 px-3 py-1.5 text-sm"
            onClick={onConvertToRoutine}
          >
            Convert to routine
          </button>
        ) : null}
      </div>
    </article>
  );
}
