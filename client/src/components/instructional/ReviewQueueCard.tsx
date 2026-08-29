import type { InstructionalReviewQueueRow } from "@shared/instructional-safety";

export interface ReviewQueueCardProps {
  item: InstructionalReviewQueueRow;
  onDecide?: (status: "approved" | "edited" | "declined" | "contact_professional") => void;
  pending?: boolean;
}

function payloadString(payload: Record<string, unknown>, key: string): string {
  const value = payload[key];
  return typeof value === "string" && value.trim() ? value : "—";
}

/**
 * Review queue card anatomy: What happened / Proposed / Why / Evidence tier / Source.
 */
export function ReviewQueueCard({ item, onDecide, pending = false }: ReviewQueueCardProps) {
  const payload = item.payload ?? {};
  return (
    <article className="rounded-xl border border-border/60 bg-card/80 px-4 py-3" data-testid="review-queue-card">
      <h3 className="font-medium text-foreground">{item.kind.replaceAll("_", " ")}</h3>
      <p className="text-sm text-muted-foreground">Status: {item.status}</p>
      <dl className="mt-3 grid gap-2 text-sm">
        <div>
          <dt className="font-medium">What happened</dt>
          <dd>{payloadString(payload, "whatHappened")}</dd>
        </div>
        <div>
          <dt className="font-medium">Proposed</dt>
          <dd>{payloadString(payload, "proposed")}</dd>
        </div>
        <div>
          <dt className="font-medium">Why</dt>
          <dd>{payloadString(payload, "why")}</dd>
        </div>
        <div>
          <dt className="font-medium">Evidence tier</dt>
          <dd>{payloadString(payload, "evidenceTier")}</dd>
        </div>
        <div>
          <dt className="font-medium">Source</dt>
          <dd>{payloadString(payload, "source")}</dd>
        </div>
      </dl>
      {item.status === "open" && onDecide ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {(["approved", "edited", "declined", "contact_professional"] as const).map((status) => (
            <button
              key={status}
              type="button"
              className="rounded-lg border px-3 py-1 text-sm font-medium"
              disabled={pending}
              onClick={() => onDecide(status)}
            >
              {status.replaceAll("_", " ")}
            </button>
          ))}
        </div>
      ) : null}
    </article>
  );
}
