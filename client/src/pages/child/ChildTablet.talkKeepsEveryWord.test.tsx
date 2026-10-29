/**
 * READY-1 §4.3 (D-34): Talk never hides words. The adaptive contract's choice limit (`maxSimultaneousChoices`)
 * applies to Learn and My World only; on Talk every tile of the board page stays in its place, so a word is where
 * the child last found it (motor planning), even when help is at its highest.
 */
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import { getAacBoard } from "@shared/communicationBoards";
import { adaptiveReadModel, server } from "../../../../test/setup";
import ChildTablet from "./ChildTablet";

vi.mock("@/lib/learn-and-play/featureFlag", () => ({ isLearnAndPlayUiEnabled: () => false }));

describe("Talk keeps every word whatever the adaptive choice limit (READY-1 §4.3)", () => {
  it("shows every tile of the Feelings page when the contract allows one choice at the highest help", async () => {
    const base = adaptiveReadModel(1);
    const overloaded = {
      ...base,
      uiContract: { ...base.uiContract, landscape: "MINIMAL_OVERLOAD", maxSimultaneousChoices: 1, singleFocus: true },
      assessmentSupportLevel: 3,
    };
    server.use(
      http.get("/api/prompts", () => HttpResponse.json([], { status: 200 })),
      http.get("/api/adaptive/state", () => HttpResponse.json(overloaded)),
      http.post("/api/adaptive/event", () => HttpResponse.json(overloaded, { status: 201 })),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <Router>
          <ChildTablet />
        </Router>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: /^Feelings$/ }));
    await screen.findByRole("button", { name: /Optimistic/ });

    const expected = getAacBoard("feelings")!.hotspots.filter((tile) => tile.page === 0).map((tile) => tile.label);
    expect(expected.length).toBeGreaterThan(1);
    for (const label of expected) expect(screen.getAllByRole("button", { name: label }).length).toBeGreaterThan(0);
  });
});
