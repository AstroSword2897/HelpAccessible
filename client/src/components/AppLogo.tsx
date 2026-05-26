import { cn } from "@/lib/utils";

export type AppLogoSize = "sm" | "md" | "lg" | "xl";

const logoDimensions: Record<AppLogoSize, { width: number; height: number }> = {
  sm: { width: 56, height: 42 },
  md: { width: 72, height: 54 },
  lg: { width: 92, height: 69 },
  xl: { width: 188, height: 141 },
};
const BRAND_TAGLINE_CLASS =
  "text-xs font-medium uppercase tracking-[0.22em] text-slate-500 dark:text-slate-400";

/**
 * AuXel brand art — render the exact provided asset.
 */
export function AppLogoMark({
  size = "md",
  className,
  title = "AUXEL",
}: {
  size?: AppLogoSize;
  className?: string;
  /** Set empty string to mark decorative-only (parent supplies label) */
  title?: string;
}) {
  const { width, height } = logoDimensions[size];
  return (
    <img
      src="/auxel-logo.png"
      width={width}
      height={height}
      alt={title}
      aria-hidden={title ? undefined : true}
      className={cn("shrink-0 select-none object-contain", className)}
    />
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
    <span className={cn("inline-flex items-center", className)}>
      <AppLogoMark size={size} title="" />
      <span className={cn("sr-only", wordClassName)}>AUXEL</span>
    </span>
  );
}

/** Stacked lockup for hero sections and auth/onboarding surfaces. */
export function AppLogoLockup({
  size = "xl",
  className,
  title = "",
  subtitle,
}: {
  size?: AppLogoSize;
  className?: string;
  title?: string;
  subtitle?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center text-center", className)}>
      <AppLogoMark size={size} className="drop-shadow-md" />
      {title ? <div className="mt-4 text-4xl font-display font-black tracking-[0.12em] uppercase text-[#104c97] dark:text-[#9ec7ff] md:text-5xl">{title}</div> : null}
      {subtitle ? <div className={cn(BRAND_TAGLINE_CLASS, "mt-2")}>{subtitle}</div> : null}
    </div>
  );
}
