import { useEffect, useMemo, useState, type ReactNode } from "react";

interface PolkaBackgroundProps {
  children: ReactNode;
  /** When true, dots slide up on scroll down and down on scroll up */
  scrollEffect?: boolean;
  /** Overall intensity; 'dots' is a bit bolder than 'soft' */
  variant?: "soft" | "dots";
}

type PolkaLayerId = "background" | "midground" | "foreground";

interface PolkaLayerConfig {
  id: PolkaLayerId;
  count: number;
  minSize: number;
  maxSize: number;
  parallax: number;
  blur: number;
  baseOpacity: number;
}

interface PolkaDot {
  id: string;
  layer: PolkaLayerId;
  xPercent: number;
  yPercent: number;
  size: number;
  opacity: number;
  floatDuration: number;
  floatDelay: number;
  floatAmplitude: number;
  /** Unit vector X for drift direction (-1 to 1) */
  floatDirX: number;
  /** Unit vector Y for drift direction (-1 to 1) */
  floatDirY: number;
}

const LAYERS: PolkaLayerConfig[] = [
  {
    id: "background",
    count: 14,
    minSize: 80,
    maxSize: 160,
    parallax: 0.08,
    blur: 8,
    baseOpacity: 0.42,
  },
  {
    id: "midground",
    count: 12,
    minSize: 90,
    maxSize: 190,
    parallax: 0.14,
    blur: 4,
    baseOpacity: 0.52,
  },
  {
    id: "foreground",
    count: 10,
    minSize: 110,
    maxSize: 220,
    parallax: 0.22,
    blur: 2,
    baseOpacity: 0.62,
  },
];

export function PolkaBackground({
  children,
  scrollEffect = false,
  variant = "soft",
}: PolkaBackgroundProps) {
  const [scrollY, setScrollY] = useState(0);

  useEffect(() => {
    if (!scrollEffect) return;
    const onScroll = () => setScrollY(window.scrollY);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [scrollEffect]);

  const dots = useMemo<PolkaDot[]>(() => {
    const rng = () => Math.random();
    const created: PolkaDot[] = [];

    for (const layer of LAYERS) {
      for (let i = 0; i < layer.count; i++) {
        const xPercent = rng() * 120 - 10; // allow some dots partly off-screen
        const yPercent = rng() * 140 - 20;

        const size =
          layer.minSize + rng() * (layer.maxSize - layer.minSize);

        const opacityJitter = (rng() - 0.5) * 0.08;
        const opacity = Math.max(
          0.25,
          Math.min(0.75, layer.baseOpacity + opacityJitter),
        );

        const floatDuration = 16; // same for all so everything moves in sync
        const floatDelay = 0; // all start together
        // Unitless multiplier for viewport-proportional movement (0.85–1.15).
        const floatAmplitude = 0.85 + rng() * 0.3;
        // Random direction: random angle -> unit vector
        const angle = rng() * 2 * Math.PI;
        const floatDirX = Math.cos(angle);
        const floatDirY = Math.sin(angle);

        created.push({
          id: `${layer.id}-${i}`,
          layer: layer.id,
          xPercent,
          yPercent,
          size,
          opacity,
          floatDuration,
          floatDelay,
          floatAmplitude,
          floatDirX,
          floatDirY,
        });
      }
    }

    return created;
  }, []);

  return (
    <div className="polka-root">
      <div
        className={`polka-gradient ${variant === "dots" ? "polka-gradient-strong" : ""}`}
        aria-hidden
      />

      {LAYERS.map((layer) => {
        const layerDots = dots.filter((d) => d.layer === layer.id);
        const parallaxOffset =
          scrollEffect && scrollY !== 0 ? -scrollY * layer.parallax : 0;

        return (
          <div
            key={layer.id}
            className={`polka-layer polka-layer-${layer.id}`}
            style={
              scrollEffect
                ? {
                    transform: `translate3d(0, ${parallaxOffset}px, 0)`,
                  }
                : undefined
            }
            aria-hidden
          >
            {layerDots.map((dot) => (
              <div
                key={dot.id}
                className="polka-dot"
                style={{
                  left: `${dot.xPercent}%`,
                  top: `${dot.yPercent}%`,
                  width: `${dot.size}px`,
                  height: `${dot.size}px`,
                  opacity: dot.opacity,
                  animationDuration: `${dot.floatDuration}s`,
                  animationDelay: `${dot.floatDelay}s`,
                  ["--polka-float-amplitude" as string]: String(dot.floatAmplitude),
                  ["--polka-dir-x" as string]: String(dot.floatDirX),
                  ["--polka-dir-y" as string]: String(dot.floatDirY),
                  filter:
                    layer.id === "background"
                      ? `blur(${layer.blur}px)`
                      : `blur(${layer.blur}px)`,
                }}
              />
            ))}
          </div>
        );
      })}

      <div className="polka-content">{children}</div>
    </div>
  );
}