/**
 * S3-2: the My World (Playtime) panel is never mounted for a mode the tablet doesn't offer, so a
 * ?mode= link can't start its queries. Counts mounts of the real tablet's panel slot.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import { server } from "../../../../test/setup";
import ChildTablet from "./ChildTablet";
// D-2: the avatar is drawn locally from the child's initial; the name is never sent in a URL.
import { avatarSrcForProfile } from "../../components/child/AvatarPicker";

const flags = { lapEnabled: false };
vi.mock("@/lib/learn-and-play/featureFlag", () => ({
  isLearnAndPlayUiEnabled: () => flags.lapEnabled,
}));

const mounts = vi.hoisted(() => ({ count: 0 }));
vi.mock("./tablet/MyWorldPanel", () => ({
  MyWorldPanel: () => {
    mounts.count += 1;
    return <div data-testid="my-world-sections" />;
  },
}));

function createWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={qc}>
        <Router>{children}</Router>
      </QueryClientProvider>
    );
  };
}

async function openTabletAt(path: string) {
  window.history.replaceState(null, "", path);
  render(<ChildTablet />, { wrapper: createWrapper() });
  await waitFor(() => {
    expect(screen.getByAltText("Avatar").getAttribute("src")).toBe(avatarSrcForProfile(null, "My child"));
  });
  await new Promise((resolve) => setTimeout(resolve, 200));
}

describe("My World panel mounting (S3-2)", () => {
  beforeEach(() => {
    mounts.count = 0;
    server.use(
      http.get("/api/prompts", () => HttpResponse.json([], { status: 200 })),
      http.get("/api/skill-assessment", () => HttpResponse.json(null, { status: 200 })),
    );
  });

  afterEach(() => {
    flags.lapEnabled = true;
  });

  it("never mounts with Learn & Play off, even from ?mode=games", async () => {
    flags.lapEnabled = false;
    await openTabletAt("/child?mode=games");

    expect(mounts.count).toBe(0);
  });

  it("mounts with Learn & Play on from ?mode=games", async () => {
    flags.lapEnabled = true;
    await openTabletAt("/child?mode=games");

    expect(mounts.count).toBeGreaterThan(0);
    expect(screen.getByTestId("my-world-sections")).toBeInTheDocument();
  });
});
