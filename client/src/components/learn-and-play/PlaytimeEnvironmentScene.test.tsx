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

  it("is the modal scope: a dialog inside it deadens the scene, not the Talk and support controls around it", () => {
    const { container } = render(
      <PlaytimeEnvironmentScene locationId="train_station" unlockedObjectIds={[]} reducedMotion>
        <div />
      </PlaytimeEnvironmentScene>,
    );
    expect(container.querySelector(".lap-environment-scene")).toHaveAttribute("data-modal-scope");
  });

  it("a new decoration choice shows even if the previous one failed to load", () => {
    const scene = (valueId: string) => (
      <PlaytimeEnvironmentScene
        locationId="train_station"
        unlockedObjectIds={[]}
        reducedMotion
        customizationChoices={{ "train_station.banner": valueId }}
      >
        <div />
      </PlaytimeEnvironmentScene>
    );
    const { rerender } = render(scene("teal"));
    fireEvent.error(screen.getByTestId("world-decor-train_station.banner"));
    expect(screen.getByTestId("world-decor-train_station.banner").style.display).toBe("none");

    rerender(scene("rose"));
    const next = screen.getByTestId("world-decor-train_station.banner");
    expect(next).toHaveAttribute("data-decor-value", "rose");
    expect(next.style.display).not.toBe("none");
  });

  it("the planter's flowers rise above the painted pot rather than hiding inside it", () => {
    // Geometry from the art: train_station fg.svg paints the pot's leaves from y 310, its rim at
    // y 344 and its body down to y 395 (800x450 scene); decor/planter-*.svg (90x90) has flower
    // heads down to y 57 and stems ending near y 82. The decoration sits behind fg, so the heads
    // must clear the painted leaves and the stems must end behind the leaves or the pot.
    render(
      <PlaytimeEnvironmentScene
        locationId="train_station"
        unlockedObjectIds={[]}
        reducedMotion
        customizationChoices={{ "train_station.planter": "red" }}
      >
        <div />
      </PlaytimeEnvironmentScene>,
    );
    const img = screen.getByTestId("world-decor-train_station.planter");
    const top = (parseFloat(img.style.top) / 100) * SCENE_ART_HEIGHT;
    const size = (parseFloat(img.style.width) / 100) * SCENE_ART_WIDTH;
    const left = (parseFloat(img.style.left) / 100) * SCENE_ART_WIDTH;
    expect(top + (57 / 90) * size).toBeLessThan(310);
    const stemEnd = top + (82 / 90) * size;
    expect(stemEnd).toBeGreaterThanOrEqual(310);
    expect(stemEnd).toBeLessThanOrEqual(395);
    // Centred over the pot (x 10-82, centre 46); the bouquet is centred in its 90-wide box.
    expect(Math.abs(left + size / 2 - 46)).toBeLessThan(8);
  });
});
