import { Button } from "@/components/ui/button";
import { AppLogoMark } from "@/components/AppLogo";

interface EmptyStateProps {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

/** The logo, one sentence and one action, in place of empty tiles and charts (docs/UI_REFRESH.md). */
export function EmptyState({ message, actionLabel, onAction }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-[var(--radius-card)] border border-dashed border-border p-6 text-center">
      <AppLogoMark size="sm" title="" />
      <p className="text-[length:var(--type-body-lg)]">{message}</p>
      {actionLabel && onAction ? (
        <Button type="button" variant="pressable" size="lg" onClick={onAction}>
          {actionLabel}
        </Button>
      ) : null}
    </div>
  );
}
