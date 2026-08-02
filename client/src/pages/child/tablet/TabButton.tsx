import type { ReactNode } from "react";

export function TabButton({
  active,
  onClick,
  icon,
  label,
  color,
}: {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  label: string;
  color: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={`
        px-6 py-2 rounded-2xl flex items-center gap-3 transition-all duration-300 tablet-button-press
        ${active ? `${color} shadow-lg scale-105` : "bg-muted text-muted-foreground hover:bg-card hover:shadow"}
      `}
    >
      {icon}
      <span className="font-display font-bold text-2xl hidden md:block">{label}</span>
    </button>
  );
}
