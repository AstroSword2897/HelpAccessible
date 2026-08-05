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
      <p className="mt-2 text-xs text-slate-500">Rationale id: {rationaleId}</p>
      <p className="mt-3 text-sm">
        Pattern: <strong>{pattern}</strong> (confidence {(confidence * 100).toFixed(0)}%)
      </p>
      <h3 className="mt-3 text-sm font-medium">Data used</h3>
      <ul className="list-disc pl-5 text-sm">
        {dataUsed.map((d) => (
          <li key={d}>{d}</li>
        ))}
      </ul>
      <h3 className="mt-3 text-sm font-medium">Alternatives</h3>
      <ul className="list-disc pl-5 text-sm">
        {alternatives.map((a) => (
          <li key={a}>{a}</li>
        ))}
      </ul>
      {aiText ? (
        <p className="mt-3 rounded bg-slate-50 p-2 text-sm text-slate-700">{sanitizeAiText(aiText)}</p>
      ) : null}
    </aside>
  );
}
