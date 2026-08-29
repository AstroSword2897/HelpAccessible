import {
  resolvePartnerMirrorCopy,
  STATIC_PARTNER_PROMPTS,
  type PartnerMirrorPlan,
} from "@shared/learn-and-play/play-comm";
import type { PlayCommFunctionalSupportEventView } from "@/lib/learn-and-play/play-comm/fetchFunctionalSupportEvents";

export interface PartnerMirrorProps {
  latestEvent?: PlayCommFunctionalSupportEventView | null;
  plans?: readonly PartnerMirrorPlan[];
  onAcknowledge?: (event: PlayCommFunctionalSupportEventView) => void;
  acknowledgePending?: boolean;
}

/**
 * Caregiver Partner Mirror. When a child selects an approved plan response,
 * only that plan's partnerResponse is shown. Idle state uses static prompts.
 */
export function PartnerMirror({
  latestEvent,
  plans = [],
  onAcknowledge,
  acknowledgePending = false,
}: PartnerMirrorProps) {
  const copy = resolvePartnerMirrorCopy(
    latestEvent
      ? { responseId: latestEvent.responseId, contextId: latestEvent.contextId }
      : null,
    plans,
  );

  return (
    <section className="rounded border p-4" data-testid="partner-mirror">
      <h2 className="text-lg font-medium">Partner Mirror</h2>
      <p className="mt-1 text-sm text-slate-600">
        Follow the wording the team already approved. Do not add extra demands.
      </p>
      {copy.kind === "plan" ? (
        <div className="mt-3 space-y-3">
          <p className="text-base text-slate-900" data-testid="partner-mirror-plan-copy">
            {copy.text}
          </p>
          {latestEvent && onAcknowledge ? (
            <button
              type="button"
              className="rounded border px-3 py-1 text-sm"
              disabled={acknowledgePending}
              onClick={() => onAcknowledge(latestEvent)}
            >
              I followed this
            </button>
          ) : null}
        </div>
      ) : (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm" data-testid="partner-mirror-idle">
          {(copy.prompts ?? STATIC_PARTNER_PROMPTS).map((prompt) => (
            <li key={prompt}>{prompt}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
