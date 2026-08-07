import { memo } from "react";

export interface StarJarWidgetProps {
  currentStars: number;
  nextMilestone: number;
}

/**
 * Props-only star jar. `currentStars` may exceed `nextMilestone`; fill clamps to 100%.
 * Later: overflow affordance / second bar toward the following milestone.
 * No store or fly-in animation logic here.
 */
export const StarJarWidget = memo(function StarJarWidget({
  currentStars,
  nextMilestone,
}: StarJarWidgetProps) {
  const fillPercent =
    nextMilestone <= 0 ? 100 : Math.min(100, (currentStars / nextMilestone) * 100);
  const remaining = Math.max(0, nextMilestone - currentStars);
  const label = `${currentStars} stars, ${remaining} needed for next reward`;

  return (
    <div
      className="lap-star-jar"
      role="status"
      aria-label={label}
      data-testid="star-jar"
    >
      <div className="lap-star-jar__glass" aria-hidden="true">
        <div
          className="lap-star-jar__fill"
          data-testid="star-jar-fill"
          style={{ height: `${fillPercent}%` }}
        />
      </div>
      <p className="lap-star-jar__ratio" data-testid="star-jar-ratio">
        {currentStars}/{nextMilestone}
      </p>
    </div>
  );
});
