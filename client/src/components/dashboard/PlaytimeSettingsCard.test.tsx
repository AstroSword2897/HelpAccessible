import React from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { server } from "../../../../test/setup";
import { PlaytimeSettingsCard } from "./PlaytimeSettingsCard";

function renderCard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <PlaytimeSettingsCard childId={1} childName="Kid" />
    </QueryClientProvider>,
  );
}

describe("PlaytimeSettingsCard", () => {
  it("renders every control and reflects fetched settings", async () => {
    renderCard();

    await waitFor(() => {
      expect(screen.getByText("Enable Playtime for Kid")).toBeInTheDocument();
    });
    expect(screen.getByText("Available worlds")).toBeInTheDocument();
    expect(screen.getByText("Available activity categories")).toBeInTheDocument();
    expect(screen.getByText("Session duration (minutes)")).toBeInTheDocument();
    expect(screen.getByText("Sensory presentation")).toBeInTheDocument();
    expect(screen.getByText("Communication modes allowed during Playtime")).toBeInTheDocument();
    expect(screen.getByText("Required activities")).toBeInTheDocument();

    // AAC is always checked and its checkbox is disabled — cannot be unchecked from this UI.
    const aacCheckbox = screen.getByLabelText("AAC symbols (always available)") as HTMLInputElement;
    expect(aacCheckbox.checked).toBe(true);
    expect(aacCheckbox.disabled).toBe(true);
  });

  it("toggling a world checkbox and saving PATCHes the update", async () => {
    let patchedBody: Record<string, unknown> | null = null;
    server.use(
      http.patch("/api/playtime/settings", async ({ request }) => {
        patchedBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ ...patchedBody, childId: 1 }, { status: 200 });
      }),
    );
    renderCard();

    await waitFor(() => {
      expect(screen.getByText("Available worlds")).toBeInTheDocument();
    });

    const dinoDigCheckbox = screen.getByLabelText("Dino Dig") as HTMLInputElement;
    fireEvent.click(dinoDigCheckbox);

    fireEvent.click(screen.getByText("Save Playtime settings"));

    await waitFor(() => {
      expect(patchedBody).not.toBeNull();
    });
    expect((patchedBody as unknown as { allowedWorldIds: string[] }).allowedWorldIds).not.toContain(
      "dino_dig",
    );
  });
});
