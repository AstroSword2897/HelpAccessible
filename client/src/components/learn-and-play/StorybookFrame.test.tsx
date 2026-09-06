import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { StorybookFrame } from "./StorybookFrame";
import { AacShadowRow } from "./play-comm/AacShadowRow";
import { NeutralStopOptions } from "./play-comm/NeutralStopOptions";
import { CORE40_CATALOG } from "@shared/learn-and-play/play-comm";

function mockReducedMotion(reduced: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("prefers-reduced-motion") ? reduced : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

describe("StorybookFrame", () => {
  beforeEach(() => mockReducedMotion(false));
  afterEach(() => vi.unstubAllGlobals());

  it("falls back to ThemeEngine when illustratedWorld is off", () => {
    const { container } = render(
      <StorybookFrame themeId="train_station" illustratedWorld={false}>
        <button type="button">Play</button>
      </StorybookFrame>,
    );
    expect(container.querySelector("[data-illustrated-world]")).toBeNull();
    expect(container.querySelector(".lap-theme-engine")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
  });

  it("renders the layer stack with decorative, non-interactive layers", () => {
    const { container } = render(
      <StorybookFrame themeId="train_station" domainId="communication" illustratedWorld>
        <button type="button">Play</button>
      </StorybookFrame>,
    );

    const layers = container.querySelectorAll("img[data-layer]");
    expect(layers.length).toBe(5);
    for (const layer of Array.from(layers)) {
      expect(layer).toHaveAttribute("aria-hidden", "true");
      expect(layer).toHaveAttribute("alt", "");
      expect((layer as HTMLElement).style.pointerEvents).toBe("none");
    }
  });

  it("keeps the interactive layer above every decorative layer except fg trim", () => {
    const { container } = render(
      <StorybookFrame themeId="dino_dig" illustratedWorld>
        <button type="button">Choose</button>
      </StorybookFrame>,
    );

    const interactive = container.querySelector<HTMLElement>("[data-layer='interactive']");
    expect(interactive).not.toBeNull();
    const interactiveZ = Number(interactive!.style.zIndex);

    const blocking = Array.from(container.querySelectorAll<HTMLElement>("img[data-layer]")).filter(
      (el) => Number(el.style.zIndex) > interactiveZ,
    );

    // Only the foreground trim may sit above; it must not capture taps (AAC/Stop stay hit-testable).
    for (const el of blocking) {
      expect(el.dataset.layer).toBe("fg");
      expect(el.style.pointerEvents).toBe("none");
    }
  });

  it("uses a domain midground for priority domains and theme mid otherwise", () => {
    const { container: comm } = render(
      <StorybookFrame themeId="train_station" domainId="communication" illustratedWorld>
        <span />
      </StorybookFrame>,
    );
    expect(comm.querySelector("img[data-layer='mid']")).toHaveAttribute(
      "src",
      "/assets/themes/train_station/scenes/communication/mid.svg",
    );

    const { container: daily } = render(
      <StorybookFrame themeId="train_station" domainId="daily_living" illustratedWorld>
        <span />
      </StorybookFrame>,
    );
    expect(daily.querySelector("img[data-layer='mid']")).toHaveAttribute(
      "src",
      "/assets/themes/train_station/layers/mid.svg",
    );
  });

  it("reduced motion removes parallax offsets from every layer", () => {
    mockReducedMotion(true);
    const { container } = render(
      <StorybookFrame themeId="train_station" illustratedWorld>
        <span />
      </StorybookFrame>,
    );
    for (const layer of Array.from(container.querySelectorAll<HTMLElement>("img[data-layer]"))) {
      expect(layer.style.transform).toBe("");
    }
  });

  it("motion-allowed renders parallax offsets", () => {
    const { container } = render(
      <StorybookFrame themeId="train_station" illustratedWorld>
        <span />
      </StorybookFrame>,
    );
    const far = container.querySelector<HTMLElement>("img[data-layer='far']");
    expect(far!.style.transform).toContain("translate3d");
  });

  it("AAC Shadow I/Want/Help/More/Stop/Go stay clickable over illustrated layers", () => {
    const onSelect = vi.fn();
    const symbols = CORE40_CATALOG.filter((s) =>
      ["i", "want", "help", "more", "stop", "go"].includes(s.id),
    );
    render(
      <div>
        <StorybookFrame themeId="train_station" illustratedWorld>
          <button type="button">Play</button>
        </StorybookFrame>
        <AacShadowRow symbols={symbols} onSelect={onSelect} />
      </div>,
    );
    for (const label of ["I", "Want", "Help", "More", "Stop", "Go"]) {
      fireEvent.click(screen.getByRole("button", { name: label }));
    }
    expect(onSelect).toHaveBeenCalledTimes(6);
  });

  it("Neutral Stop stays reachable above illustrated layers", () => {
    const onChoose = vi.fn();
    render(
      <div>
        <StorybookFrame themeId="dino_dig" illustratedWorld>
          <button type="button">Play</button>
        </StorybookFrame>
        <NeutralStopOptions visible onChoose={onChoose} />
      </div>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Stay quietly" }));
    expect(onChoose).toHaveBeenCalledWith("stay_quietly");
  });
});
