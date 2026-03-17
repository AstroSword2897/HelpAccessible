import { useState, useEffect, type ReactNode } from "react";

interface PolkaBackgroundProps {
  children: ReactNode;
  /** When true, dots slide up on scroll down and down on scroll up */
  scrollEffect?: boolean;
}

export function PolkaBackground({ children, scrollEffect = false }: PolkaBackgroundProps) {
  const [scrollY, setScrollY] = useState(0);

  useEffect(() => {
    if (!scrollEffect) return;
    const onScroll = () => setScrollY(window.scrollY);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [scrollEffect]);

  return (
    <div className="min-h-full min-w-full flex flex-col relative">
      <div
        className="absolute inset-0 z-0 bg-polka-dots"
        style={
          scrollEffect
            ? { transform: `translateY(${-scrollY * 0.25}px)`, willChange: "transform" }
            : undefined
        }
        aria-hidden
      />
      <div className="relative z-10 flex flex-col flex-1">{children}</div>
    </div>
  );
}
