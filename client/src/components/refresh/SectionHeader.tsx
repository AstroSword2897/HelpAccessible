import type { ReactNode } from "react";

interface SectionHeaderProps {
  title: string;
  description: string;
  icon?: ReactNode;
}

/** Icon, title and one line (docs/UI_REFRESH.md). */
export function SectionHeader({ title, description, icon }: SectionHeaderProps) {
  return (
    <div className="flex items-start gap-3">
      {icon ? <span aria-hidden="true" className="mt-1 shrink-0">{icon}</span> : null}
      <div>
        <h2 className="text-[length:var(--type-display-3)] font-bold leading-tight">{title}</h2>
        <p className="text-[length:var(--type-body-lg)] text-muted-foreground">{description}</p>
      </div>
    </div>
  );
}
