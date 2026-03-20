import { cn } from "@/lib/utils";

const VIEWBOX = "0 0 40 40";

const LOGO_PATHS = (
  <>
    {/* Rounded tile */}
    <rect width="40" height="40" rx="10" className="fill-primary" />
    {/* Stylized "A" — paths of support / upward motion */}
    <path
      d="M12 28 L20 11 L28 28"
      className="stroke-primary-foreground"
      strokeWidth="2.6"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M14.5 23.5h11"
      className="stroke-primary-foreground"
      strokeWidth="2.6"
      strokeLinecap="round"
    />
  </>
);

export type AppLogoSize = "sm" | "md" | "lg" | "xl";

const sizePx: Record<AppLogoSize, number> = {
  sm: 28,
  md: 36,
  lg: 44,
  xl: 56,
};

/**
 * AuXel wordmark icon — use beside headings and in navigation.
 * Replaces the previous Compass / plain “A” tile.
 */
export function AppLogoMark({
  size = "md",
  className,
  title = "AuXel",
}: {
  size?: AppLogoSize;
  className?: string;
  /** Set empty string to mark decorative-only (parent supplies label) */
  title?: string;
}) {
  const px = sizePx[size];
  return (
    <svg
      viewBox={VIEWBOX}
      width={px}
      height={px}
      className={cn("shrink-0 select-none", className)}
      role="img"
      aria-hidden={title ? undefined : true}
    >
      {title ? <title>{title}</title> : null}
      {LOGO_PATHS}
    </svg>
  );
}

/** Logo + wordmark row (dashboard / headers). */
export function AppLogoWordmark({
  size = "md",
  className,
  wordClassName,
}: {
  size?: AppLogoSize;
  className?: string;
  wordClassName?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <AppLogoMark size={size} title="" />
      <span className={cn("font-display font-bold text-foreground", wordClassName)}>AuXel</span>
    </span>
  );
}
