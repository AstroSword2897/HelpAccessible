import { AI_RESTATEMENT_PREFIX, RECOMMENDATION_DISCLOSURE } from "@/lib/recommendationDisclosure";

interface WhyThisDrawerProps {
  open: boolean;
  onClose: () => void;
  dataUsed: string[];
  pattern: string;
  confidence: number;
  alternatives: string[];
  rationaleId: string;
  aiText?: string;
}

function sanitizeAiText(text: string): string {
  return text.replace(/[<>]/g, "");
}

export function WhyThisDrawer({
  open,
  onClose,
  dataUsed,
  pattern,
  confidence,
  alternatives,
  rationaleId,
  aiText,
}: WhyThisDrawerProps) {
  if (!open) return null;
  return (
    <aside
      className="fixed inset-y-0 right-0 z-40 w-full max-w-md overflow-y-auto border-l bg-white p-4 shadow-xl"
      aria-label="Why this recommendation"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Why this?</h2>
        <button type="button" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>
      <p className="mt-3 max-w-prose type-support">{RECOMMENDATION_DISCLOSURE}</p>
      {aiText ? (
        <p className="mt-3 max-w-prose rounded bg-slate-50 p-2 type-body text-slate-700">
          <span className="block font-medium mb-1">{AI_RESTATEMENT_PREFIX}</span>
          {sanitizeAiText(aiText)}
        </p>
      ) : null}
      <p className="mt-3 type-body">
        Suggestion type: <strong>{pattern}</strong>
      </p>
      <p className="mt-1 type-support">
        How sure we are: {(confidence * 100).toFixed(0)}%
      </p>
      <h3 className="mt-3 text-sm font-medium">What we looked at</h3>
      <ul className="list-disc pl-5 text-sm">
        {dataUsed.map((d) => (
          <li key={d}>{d}</li>
        ))}
      </ul>
      <h3 className="mt-3 text-sm font-medium">Other options</h3>
      <ul className="list-disc pl-5 text-sm">
        {alternatives.map((a) => (
          <li key={a}>{a}</li>
        ))}
      </ul>
      <details className="mt-4 text-xs text-slate-500">
        <summary className="cursor-pointer">Technical details</summary>
        <p className="mt-1">Rationale id: {rationaleId}</p>
      </details>
    </aside>
  );
}
