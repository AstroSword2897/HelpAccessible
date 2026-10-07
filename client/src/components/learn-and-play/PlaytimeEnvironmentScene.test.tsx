import React from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "fs";
import { join } from "path";
import { LAP_THEME_IDS } from "@shared/learn-and-play/themeRegistry";
import {
  PlaytimeEnvironmentScene,
  SCENE_ART_HEIGHT,
  SCENE_ART_WIDTH,
  SCENE_ASPECT_RATIO,
} from "./PlaytimeEnvironmentScene";
import { ENVIRONMENT_LAYER_NAMES, environmentLayerAssetPath } from "./environmentAssetRegistry";

describe("PlaytimeEnvironmentScene", () => {
  it("renders exactly 5 named layers (4 image + 1 interactive) — within the <=6 cap", () => {
    const { container } = render(
      <PlaytimeEnvironmentScene locationId="train_station" unlockedObjectIds={[]} reducedMotion={false}>
        <div>content</div>
      </PlaytimeEnvironmentScene>,
    );
    const layers = container.querySelectorAll("[data-layer]");
    expect(layers.length).toBe(5);
    const names = Array.from(layers).map((el) => el.getAttribute("data-layer")).sort();
    expect(names).toEqual(["bg", "far", "fg", "interactive", "mid"]);
  });

  it("shows an unlocked object only when its id is in unlockedObjectIds", () => {
    const { rerender } = render(
      <PlaytimeEnvironmentScene locationId="train_station" unlockedObjectIds={[]} reducedMotion={false}>
        <div />
      </PlaytimeEnvironmentScene>,
    );
    expect(screen.queryByTestId("world-object-train_station.bench")).not.toBeInTheDocument();

    rerender(
      <PlaytimeEnvironmentScene
        locationId="train_station"
        unlockedObjectIds={["train_station.bench"]}
        reducedMotion={false}
      >
        <div />
      </PlaytimeEnvironmentScene>,
    );
    expect(screen.getByTestId("world-object-train_station.bench")).toBeInTheDocument();
  });

  it("never shows another location's unlocked object", () => {
    render(
      <PlaytimeEnvironmentScene
        locationId="train_station"
        unlockedObjectIds={["dino_dig.flag"]}
        reducedMotion={false}
      >
        <div />
      </PlaytimeEnvironmentScene>,
    );
    expect(screen.queryByTestId("world-object-dino_dig.flag")).not.toBeInTheDocument();
  });

  it("zeroes parallax transform under reduced motion", () => {
    const { container: reduced } = render(
      <PlaytimeEnvironmentScene locationId="dino_dig" unlockedObjectIds={[]} reducedMotion>
        <div />
      </PlaytimeEnvironmentScene>,
    );
    const far = reduced.querySelector('[data-layer="far"]') as HTMLElement;
    expect(far.style.transform).toBe("");

    const { container: normal } = render(
      <PlaytimeEnvironmentScene locationId="dino_dig" unlockedObjectIds={[]} reducedMotion={false}>
        <div />
      </PlaytimeEnvironmentScene>,
    );
    const farNormal = normal.querySelector('[data-layer="far"]') as HTMLElement;
    expect(farNormal.style.transform).not.toBe("");
  });

  it("hides a layer image on load error instead of showing a broken-image icon", () => {
    const { container } = render(
      <PlaytimeEnvironmentScene locationId="train_station" unlockedObjectIds={[]} reducedMotion={false}>
        <div />
      </PlaytimeEnvironmentScene>,
    );
    const far = container.querySelector('[data-layer="far"]') as HTMLImageElement;
    fireEvent.error(far);
    expect(far.style.display).toBe("none");
  });

  it("keeps the artwork's aspect ratio, so hotspot percentages stay on the art (no cover crop)", () => {
    const { container } = render(
      <PlaytimeEnvironmentScene locationId="train_station" unlockedObjectIds={[]} reducedMotion={false}>
        <div />
      </PlaytimeEnvironmentScene>,
    );
    const scene = container.querySelector(".lap-environment-scene");
    expect(scene).toHaveAttribute("data-aspect", SCENE_ASPECT_RATIO);
    expect(SCENE_ASPECT_RATIO).toBe("800 / 450");
  });

  it("every environment layer is drawn on the scene's 800x450 viewBox", () => {
    for (const locationId of LAP_THEME_IDS) {
      for (const layer of ENVIRONMENT_LAYER_NAMES) {
        const svg = readFileSync(join(process.cwd(), "client/public", environmentLayerAssetPath(locationId, layer)), "utf8");
        expect(svg, `${locationId}/${layer}`).toContain(`viewBox="0 0 ${SCENE_ART_WIDTH} ${SCENE_ART_HEIGHT}"`);
      }
    }
  });
});
