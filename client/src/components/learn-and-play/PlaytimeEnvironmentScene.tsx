import type { CSSProperties, ReactNode } from "react";
import { motion } from "framer-motion";
import type { LapThemeId } from "@shared/learn-and-play/themeRegistry";
import { WORLD_OBJECT_CATALOG } from "@shared/learn-and-play/worldState";
import { customizationOptionsForLocation } from "@shared/learn-and-play/worldCustomization";
import {
  environmentDecorAssetPath,
  environmentLayerAssetPath,
  environmentObjectAssetPath,
  type EnvironmentLayerName,
} from "./environmentAssetRegistry";

/** Every environment layer is drawn on an 800×450 viewBox. */
export const SCENE_ART_WIDTH = 800;
export const SCENE_ART_HEIGHT = 450;
export const SCENE_ASPECT_RATIO = `${SCENE_ART_WIDTH} / ${SCENE_ART_HEIGHT}`;

const LAYER_STYLE: CSSProperties = {
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  objectFit: "cover",
  pointerEvents: "none",
};

type HotspotPosition = { left: string; top: string };
type ObjectPlacement = HotspotPosition & { width: string };

/** Placed against the painted scene: each hotspot sits on the thing it refers to. */
const HOTSPOT_POSITIONS: Record<LapThemeId, Record<string, HotspotPosition>> = {
  train_station: {
    departure_board: { left: "20%", top: "60%" },
    ticket_booth: { left: "62%", top: "72%" },
    board_the_train: { left: "85%", top: "60%" },
    bench: { left: "33%", top: "84%" },
  },
  dino_dig: {
    dig_site_a: { left: "29%", top: "80%" },
    sifting_tray: { left: "57%", top: "64%" },
    dig_site_b: { left: "62%", top: "86%" },
    flag: { left: "78%", top: "58%" },
  },
};

/** Unlocked world objects land where they would actually stand in the scene. */
const OBJECT_POSITIONS: Record<string, ObjectPlacement> = {
  "train_station.bench": { left: "28%", top: "74%", width: "14%" },
  "train_station.ticket_booth": { left: "58%", top: "56%", width: "11%" },
  "train_station.train_car": { left: "56%", top: "76%", width: "20%" },
  "dino_dig.flag": { left: "80%", top: "50%", width: "9%" },
  "dino_dig.fossil": { left: "21%", top: "76%", width: "16%" },
};

/**
 * Slow, low-contrast drift so each place feels alive without becoming busy. Rendered only
 * when motion is allowed (OS preference and the caregiver's reducedMotion setting are
 * already combined by the caller), decorative, and never interactive.
 */
type AmbientSpec = {
  id: string;
  className: string;
  style: CSSProperties;
  drift: number;
  durationSec: number;
};

const AMBIENT: Record<LapThemeId, AmbientSpec[]> = {
  train_station: [
    {
      id: "cloud-a",
      className: "rounded-full bg-white/25 blur-[2px]",
      style: { left: "14%", top: "16%", width: "16%", height: "5%" },
      drift: 26,
      durationSec: 19,
    },
    {
      id: "cloud-b",
      className: "rounded-full bg-white/20 blur-[2px]",
      style: { left: "62%", top: "26%", width: "12%", height: "4%" },
      drift: -20,
      durationSec: 23,
    },
    {
      id: "steam",
      className: "rounded-full bg-white/20 blur-[3px]",
      style: { left: "72%", top: "44%", width: "9%", height: "7%" },
      drift: 14,
      durationSec: 11,
    },
  ],
  dino_dig: [
    {
      id: "dust-a",
      className: "rounded-full bg-amber-100/25 blur-[3px]",
      style: { left: "34%", top: "62%", width: "14%", height: "5%" },
      drift: 22,
      durationSec: 17,
    },
    {
      id: "dust-b",
      className: "rounded-full bg-amber-50/20 blur-[3px]",
      style: { left: "66%", top: "70%", width: "11%", height: "4%" },
      drift: -18,
      durationSec: 21,
    },
  ],
};

/** Where each customizable decoration hangs in the scene. */
const DECOR_POSITIONS: Record<string, ObjectPlacement> = {
  "train_station.banner": { left: "32%", top: "52%", width: "22%" },
  // Flowers rising out of the pot fg.svg paints at x 10-82 (leaves from y 310, rim y 344): the
  // stems end behind the painted leaves (fg is drawn above decorations) and the heads clear them.
  "train_station.planter": { left: "0.25%", top: "56%", width: "11%" },
  "dino_dig.pennant": { left: "22%", top: "40%", width: "8%" },
  "dino_dig.crate_tag": { left: "42%", top: "60%", width: "9%" },
};

export function hotspotPosition(locationId: LapThemeId, hotspotId: string): HotspotPosition {
  return HOTSPOT_POSITIONS[locationId][hotspotId] ?? { left: "50%", top: "50%" };
}

type Props = {
  locationId: LapThemeId;
  unlockedObjectIds: string[];
  reducedMotion: boolean;
  /** AU-PLAY-05: option id -> chosen preset value id. Absent renders the scene undecorated. */
  customizationChoices?: Record<string, string>;
  children: ReactNode;
};

/**
 * Four-layer scene (far/bg/mid/fg) + one interactive layer = 5 total, one under the
 * ticket's <=6 visual-layer cap. Mirrors StorybookFrame.tsx's proven pattern (parallax
 * zeroed under reduced motion, aria-hidden decoration, per-image onError degrade) but
 * with its own dedicated environment asset set — see environmentAssetRegistry.ts.
 * Unlocked world objects and ambient drift are content *within* those layers, not
 * additional compositing layers.
 */
export function PlaytimeEnvironmentScene({
  locationId,
  unlockedObjectIds,
  reducedMotion,
  customizationChoices,
  children,
}: Props) {
  const parallax = reducedMotion ? 0 : 4;
  const stack: Array<[EnvironmentLayerName, number, number]> = [
    ["far", -parallax * 2, 1],
    ["bg", -parallax, 2],
    ["mid", 0, 3],
    ["fg", parallax, 5],
  ];

  const unlockedObjects = WORLD_OBJECT_CATALOG.filter(
    (obj) => obj.locationId === locationId && unlockedObjectIds.includes(obj.id),
  );

  return (
    <div
      className="lap-environment-scene relative overflow-hidden rounded-2xl"
      data-location={locationId}
      // A dialog opened inside the scene deadens only the scene (useModalBackground): the child's
      // Talk and support controls sit outside it and stay reachable.
      data-modal-scope=""
      data-aspect={SCENE_ASPECT_RATIO}
      style={{
        // Same shape as the artwork, so `cover` never crops it and every percentage-placed
        // hotspot or object stays on the feature it names, in portrait as in landscape.
        // At most 60vh tall: the width shrinks rather than the art being cropped.
        aspectRatio: SCENE_ASPECT_RATIO,
        width: `min(100%, calc(60vh * ${SCENE_ART_WIDTH} / ${SCENE_ART_HEIGHT}))`,
        marginInline: "auto",
        backgroundColor: "#f7f5f2",
      }}
    >
      {stack.map(([name, y, z]) => (
        <img
          key={name}
          src={environmentLayerAssetPath(locationId, name)}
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
      ))}

      {!reducedMotion
        ? AMBIENT[locationId].map((spec) => (
            <motion.div
              key={spec.id}
              aria-hidden
              data-ambient={spec.id}
              className={`pointer-events-none absolute ${spec.className}`}
              style={{ ...spec.style, zIndex: 4 }}
              animate={{ x: [0, spec.drift, 0] }}
              transition={{ duration: spec.durationSec, repeat: Infinity, ease: "easeInOut" }}
            />
          ))
        : null}

      {unlockedObjects.map((obj) => {
        const pos = OBJECT_POSITIONS[obj.id] ?? { left: "50%", top: "50%", width: "14%" };
        return (
          <img
            key={obj.id}
            src={environmentObjectAssetPath(locationId, obj.id)}
            alt=""
            aria-hidden
            data-testid={`world-object-${obj.id}`}
            style={{
              position: "absolute",
              left: pos.left,
              top: pos.top,
              width: pos.width,
              zIndex: 4,
              pointerEvents: "none",
            }}
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = "none";
            }}
          />
        );
      })}

      {customizationChoices
        ? customizationOptionsForLocation(locationId).map((option) => {
            const valueId = customizationChoices[option.id];
            if (!valueId) return null;
            const pos = DECOR_POSITIONS[option.id];
            if (!pos) return null;
            return (
              <img
                // Keyed by the value too: a new choice gets a fresh <img>, so a display:none left by
                // an earlier failed load can't hide it.
                key={`${option.id}:${valueId}`}
                src={environmentDecorAssetPath(locationId, option.slot, valueId)}
                alt=""
                aria-hidden
                data-testid={`world-decor-${option.id}`}
                data-decor-value={valueId}
                style={{
                  position: "absolute",
                  left: pos.left,
                  top: pos.top,
                  width: pos.width,
                  zIndex: 4,
                  pointerEvents: "none",
                }}
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).style.display = "none";
                }}
              />
            );
          })
        : null}

      <div className="absolute inset-0 p-4" style={{ zIndex: 6 }} data-layer="interactive">
        {children}
      </div>
    </div>
  );
}
