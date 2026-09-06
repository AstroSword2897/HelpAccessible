import type { CSSProperties, ReactNode } from "react";
import type { DomainId, LapThemeId } from "@shared/learn-and-play";
import { resolveSceneLayers } from "@shared/learn-and-play/sceneRegistry";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { ThemeEngine } from "./ThemeEngine";

type Props = {
  themeId: LapThemeId;
  domainId?: DomainId;
  illustratedWorld: boolean;
  children: ReactNode;
};

const LAYER_STYLE: CSSProperties = {
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  objectFit: "cover",
  pointerEvents: "none",
};

/** Quiet Palette base — no gradient on the illustrated_world path (P7). */
const ILLUSTRATED_FALLBACK_BG = "#f7f5f2";

/**
 * Six-layer DOM scene (far/bg/mid/character/interactive/fg).
 * Interactive children are real buttons. illustratedWorld false → ThemeEngine.
 */
export function StorybookFrame({ themeId, domainId, illustratedWorld, children }: Props) {
  const reduced = usePrefersReducedMotion();
  if (!illustratedWorld) {
    return <ThemeEngine theme={themeId}>{children}</ThemeEngine>;
  }

  const layers = resolveSceneLayers(themeId, domainId);
  const parallax = reduced ? 0 : 4;
  const stack: Array<[keyof typeof layers, number, number]> = [
    ["far", -parallax * 2, 1],
    ["bg", -parallax, 2],
    ["mid", 0, 3],
    ["character", parallax / 2, 4],
    ["fg", parallax, 6],
  ];

  return (
    <div
      className="lap-storybook-frame relative overflow-hidden rounded-2xl"
      data-theme={themeId}
      data-illustrated-world="true"
      style={{
        minHeight: "60vh",
        backgroundColor: ILLUSTRATED_FALLBACK_BG,
      }}
    >
      {stack.map(([name, y, z]) => {
        const src = layers[name];
        if (!src) return null;
        return (
          <img
            key={name}
            src={src}
            alt=""
            aria-hidden
            data-layer={name}
            style={{
              ...LAYER_STYLE,
              zIndex: z,
              transform: y ? `translate3d(0, ${y}px, 0)` : undefined,
            }}
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = "none";
            }}
          />
        );
      })}
      <div
        className="relative p-4"
        style={{ minHeight: "60vh", zIndex: 5 }}
        data-layer="interactive"
      >
        {children}
      </div>
    </div>
  );
}
