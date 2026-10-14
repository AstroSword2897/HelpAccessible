import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PlaytimeSettingsCard } from "./PlaytimeSettingsCard";

/**
 * The world controls added in AU-PLAY-05 (decorating and Reset world) appear only when the
 * Learn & Play UI is released. With it off, the world-state API answers 404, so a Reset button
 * would only ever fail (review of PR #223).
 */
const flag = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/learn-and-play/featureFlag", () => ({
  isLearnAndPlayUiEnabled: () => flag.on,
}));

function renderCard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <PlaytimeSettingsCard childId={1} childName="Kid" />
    </QueryClientProvider>,
  );
}

describe("PlaytimeSettingsCard world controls follow the Learn & Play release flag", () => {
  beforeEach(() => {
    flag.on = true;
  });

  it("are shown when the Learn & Play UI is on", async () => {
    renderCard();
    await waitFor(() => expect(screen.getByText("Enable Playtime for Kid")).toBeInTheDocument());
    expect(screen.getByTestId("customization-enabled")).toBeInTheDocument();
    expect(screen.getByTestId("reset-world")).toBeInTheDocument();
  });

  it("are absent when the Learn & Play UI is off", async () => {
    flag.on = false;
    renderCard();
    await waitFor(() => expect(screen.getByText("Enable Playtime for Kid")).toBeInTheDocument());
    expect(screen.queryByTestId("customization-enabled")).not.toBeInTheDocument();
    expect(screen.queryByTestId("reset-world")).not.toBeInTheDocument();
  });
});
