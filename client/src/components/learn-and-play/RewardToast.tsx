import type { RewardEvent } from "@shared/learn-and-play";

interface RewardToastProps {
  reward: RewardEvent;
  achievementTitle?: string | null;
  onDismiss: () => void;
}

/**
 * Contextual star gain after a trial — not just a bare total.
 */
export function RewardToast({ reward, achievementTitle, onDismiss }: RewardToastProps) {
  return (
    <div
      className="lap-reward-toast"
      role="status"
      aria-live="polite"
      data-testid="reward-toast"
    >
      <p className="lap-reward-toast__stars">
        {reward.stars > 0 ? `⭐ +${reward.stars} Stars` : "No stars this try"}
      </p>
      <p className="lap-reward-toast__reason">
        Reason: <strong>{reward.reasonLabel}</strong>
      </p>
      <p className="lap-reward-toast__message">{reward.message}</p>
      {achievementTitle ? (
        <p className="lap-reward-toast__achievement">Achievement: {achievementTitle}</p>
      ) : null}
      <button type="button" className="lap-reward-toast__dismiss" onClick={onDismiss}>
        Continue
      </button>
    </div>
  );
}
