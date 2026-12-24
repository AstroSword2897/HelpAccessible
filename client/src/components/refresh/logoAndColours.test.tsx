/**
 * Owner decision 2026-12-14 (docs/UI_REFRESH.md): the existing logo is used where the mascot was, and the refresh
 * keeps the app's original colour scheme — its area colours are the theme's own variables, with no new hues.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/uiRefreshFlag", () => ({ isUiRefreshEnabled: () => true }));
vi.mock("@/lib/learn-and-play/featureFlag", () => ({ isLearnAndPlayUiEnabled: () => false }));

import { EmptyState } from "./EmptyState";
import { HomeRefresh } from "@/pages/home/HomeRefresh";

const LOGO = "/auxel-logo.png";
const tokens = readFileSync(resolve(__dirname, "../../styles/tokens.css"), "utf8");

describe("logo in place of the mascot", () => {
  it("Home: the logo sits beside the Talk demo, and no mascot is drawn", () => {
    const { container } = render(
      <HomeRefresh user={null} isLoading={false} childCount={0} canOpenDashboard={false} onOpenDashboard={vi.fn()} onSignOut={vi.fn()} />,
    );
    const art = container.querySelector("[data-hero-art]");
    expect(art?.querySelector(`img[src='${LOGO}']`)).not.toBeNull();
    expect(container.querySelector("svg[data-pose]")).toBeNull();
  });

  it("EmptyState: the logo, and no mascot", () => {
    const { container } = render(<EmptyState message="Nothing logged yet." />);
    expect(container.querySelector(`img[src='${LOGO}']`)).not.toBeNull();
    expect(container.querySelector("svg[data-pose]")).toBeNull();
  });
});

describe("original colour scheme", () => {
  it.each([
    ["--area-talk", "--primary"],
    ["--area-play", "--secondary"],
    ["--area-care", "--accent"],
    ["--area-guidance", "--accent"],
  ])("%s is the theme's %s", (area, theme) => {
    expect(tokens).toMatch(new RegExp(`${area}:\\s*var\\(${theme}\\);`));
  });

  it("the refresh adds no colour overrides of its own in Calm (the theme's calm palette applies)", () => {
    const calmBlock = tokens.match(/\.tier-calm\s*\{[^}]*\}/)?.[0] ?? "";
    expect(calmBlock).not.toMatch(/--area-/);
    expect(calmBlock).not.toMatch(/--mascot-/);
  });

  it("Home paints no background of its own, so the polka dot artwork shows through (owner decision)", () => {
    const { container } = render(
      <HomeRefresh user={null} isLoading={false} childCount={0} canOpenDashboard={false} onOpenDashboard={vi.fn()} onSignOut={vi.fn()} />,
    );
    const root = container.firstElementChild as HTMLElement;
    for (const el of [root, ...root.querySelectorAll("section")]) {
      expect(el.className).not.toMatch(/(^|\s)(dark:)?bg-/);
    }
  });

  it("Home's area cards use the original card-polka style", () => {
    const { container } = render(
      <HomeRefresh user={null} isLoading={false} childCount={0} canOpenDashboard={false} onOpenDashboard={vi.fn()} onSignOut={vi.fn()} />,
    );
    const cards = container.querySelectorAll("[data-area-card]");
    expect(cards).toHaveLength(3);
    cards.forEach((card) => expect(card).toHaveClass("card-polka"));
  });
});
