/**
 * UI refresh Phase 3 (docs/UI_REFRESH.md "Phase 3: Talk tactility"): the press styling changes, and nothing the
 * child relies on does — tap timing, tile positions and tile names are identical with uiRefresh on and off.
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { AAC_BOARD_CATALOG, getAacBoard, type AacBoard } from "@shared/communicationBoards";
import { MotionTierProvider } from "@/lib/motion/MotionTierContext";
import type { MotionTier } from "@/lib/motion/tier";

const state = vi.hoisted(() => ({ uiRefresh: true }));
vi.mock("@/lib/uiRefreshFlag", () => ({ isUiRefreshEnabled: () => state.uiRefresh }));

import { BoardTileGrid } from "./BoardTileGrid";

const TIERS: MotionTier[] = ["calm", "standard", "lively"];

function board(id: string): AacBoard {
  const found = getAacBoard(id);
  if (!found) throw new Error(`board ${id} missing from the catalog`);
  return found;
}

function boardWithSafetyTile(): AacBoard {
  const found = AAC_BOARD_CATALOG.find((b) => b.layout !== "spell" && b.hotspots.some((t) => t.kind === "safety"));
  if (!found) throw new Error("no board with a safety tile");
  return found;
}

function renderGrid(b: AacBoard, opts: { flag: boolean; tier?: MotionTier; page?: number; onTileTap?: () => void }) {
  state.uiRefresh = opts.flag;
  return render(
    <MotionTierProvider tier={opts.tier ?? "standard"}>
      <BoardTileGrid board={b} pageIndex={opts.page ?? 0} supportLevel={1} onTileTap={opts.onTileTap ?? vi.fn()} />
    </MotionTierProvider>,
  );
}

const names = () => screen.getAllByRole("button").map((btn) => btn.getAttribute("aria-label"));

describe("BoardTileGrid press styling (uiRefresh)", () => {
  it("flag on: symbol tiles use the tier-aware press and drop the scale press", () => {
    renderGrid(board("daily-activities"), { flag: true });
    const tiles = screen.getAllByRole("button");
    expect(tiles.length).toBeGreaterThan(0);
    for (const tile of tiles) {
      expect(tile).toHaveClass("ui-pressable");
      expect(tile).not.toHaveClass("tablet-button-press");
    }
  });

  it("flag off: symbol tiles keep the existing scale press and no refresh class", () => {
    renderGrid(board("daily-activities"), { flag: false });
    for (const tile of screen.getAllByRole("button")) {
      expect(tile).toHaveClass("tablet-button-press");
      expect(tile).not.toHaveClass("ui-pressable");
    }
  });

  it("flag on: a safety tile gets the red press edge, a phrase tile does not", () => {
    const b = boardWithSafetyTile();
    const safety = b.hotspots.find((t) => t.kind === "safety")!;
    const phrase = b.hotspots.find((t) => t.kind === "phrase" && t.page === safety.page);
    renderGrid(b, { flag: true, page: safety.page });
    expect(screen.getByRole("button", { name: safety.label })).toHaveAttribute("data-press-edge", "safety");
    if (phrase) {
      expect(screen.getByRole("button", { name: phrase.label })).toHaveAttribute("data-press-edge", "tile");
    }
  });

  it("flag on: letter keys keep their key look and drop the scale press; flag off: unchanged", () => {
    renderGrid(board("alphabet"), { flag: true });
    const on = screen.getAllByRole("button");
    expect(on.length).toBe(26);
    for (const key of on) {
      expect(key).toHaveClass("aac-letter-key");
      expect(key).not.toHaveClass("tablet-button-press");
    }

    renderGrid(board("alphabet"), { flag: false });
    // The second render is appended; the off-flag keys are the last 26.
    const off = screen.getAllByRole("button").slice(26);
    for (const key of off) {
      expect(key).toHaveClass("aac-letter-key");
      expect(key).toHaveClass("tablet-button-press");
    }
  });
});

describe("BoardTileGrid tap timing (uiRefresh)", () => {
  for (const tier of TIERS) {
    for (const flag of [true, false]) {
      it(`${tier}, flag ${flag ? "on" : "off"}: the handler runs on the same click, once, with the tapped tile`, () => {
        const onTileTap = vi.fn();
        const b = board("daily-activities");
        renderGrid(b, { flag, tier, onTileTap });
        const first = b.hotspots.find((t) => t.page === 0)!;

        fireEvent.click(screen.getByRole("button", { name: first.label }));

        // No await between the click and this check: anything deferred would not have run yet.
        expect(onTileTap).toHaveBeenCalledTimes(1);
        expect(onTileTap.mock.calls[0]![0]).toMatchObject({ tileId: first.tileId, speak: first.speak });
      });
    }
  }

  it("flag on, Calm: a letter key fires on the same click", () => {
    const onTileTap = vi.fn();
    renderGrid(board("alphabet"), { flag: true, tier: "calm", onTileTap });
    fireEvent.click(screen.getByRole("button", { name: "A" }));
    expect(onTileTap).toHaveBeenCalledTimes(1);
    expect(onTileTap.mock.calls[0]![0]).toMatchObject({ label: "A" });
  });
});

describe("BoardTileGrid positions never move (guardrail 2)", () => {
  for (const id of ["daily-activities", "feelings", "alphabet"]) {
    it(`${id}: same tiles, same order and same columns with the flag on and off`, () => {
      const off = renderGrid(board(id), { flag: false });
      const offNames = names();
      const offCols = off.container.querySelector<HTMLElement>("[data-adaptive-density]")?.style.gridTemplateColumns;
      off.unmount();

      const on = renderGrid(board(id), { flag: true, tier: "lively" });
      expect(names()).toEqual(offNames);
      const onCols = on.container.querySelector<HTMLElement>("[data-adaptive-density]")?.style.gridTemplateColumns;
      expect(onCols).toEqual(offCols);
    });
  }

  it("flag on: a tap leaves every tile where it was, with no inline transform", () => {
    const { container } = renderGrid(board("daily-activities"), { flag: true, tier: "lively" });
    const before = names();
    const grid = container.querySelector<HTMLElement>("[data-adaptive-density]")!;
    fireEvent.click(within(grid).getAllByRole("button")[2]!);
    expect(names()).toEqual(before);
    expect(container.querySelectorAll("[style*='transform']")).toHaveLength(0);
  });

  it("the grid has no layout animation: no framer-motion import", () => {
    const source = readFileSync(resolve(__dirname, "BoardTileGrid.tsx"), "utf8");
    expect(source).not.toMatch(/from ["']framer-motion["']/);
  });
});
