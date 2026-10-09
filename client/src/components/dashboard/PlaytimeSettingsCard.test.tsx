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

  // Re-review of AU-PLAY-02 1b: the server rejects required activities outside the allowed
  // activity types, so the card must never send that combination and must show a rejected save.
  it("unticking an activity category drops its required activities from the form and the save", async () => {
    let patchedBody: Record<string, unknown> | null = null;
    server.use(
      http.get("/api/playtime/settings", () =>
        HttpResponse.json({
          childId: 1,
          playtimeEnabled: true,
          allowedWorldIds: null,
          allowedDomainIds: null,
          sessionDurationMinutes: null,
          sensoryIntensity: "standard",
          reducedMotion: false,
          soundEnabled: true,
          allowedCommunicationModalities: ["aac_symbol"],
          requiredSubdomainIds: ["comm_request"],
          customizationEnabled: false,
          allowedCustomizationIds: null,
        }),
      ),
      http.patch("/api/playtime/settings", async ({ request }) => {
        patchedBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ ...patchedBody, childId: 1 }, { status: 200 });
      }),
    );
    renderCard();
    await waitFor(() => expect(screen.getByLabelText("Requesting")).toBeInTheDocument());
    expect((screen.getByLabelText("Requesting") as HTMLInputElement).checked).toBe(true);

    fireEvent.click(screen.getByLabelText("Communication"));
    // Communication's required activities are no longer offered once the category is off.
    expect(screen.queryByLabelText("Requesting")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("Save Playtime settings"));
    await waitFor(() => expect(patchedBody).not.toBeNull());
    const body = patchedBody as unknown as { allowedDomainIds: string[]; requiredSubdomainIds: string[] };
    expect(body.allowedDomainIds).not.toContain("communication");
    expect(body.requiredSubdomainIds).not.toContain("comm_request");
  });

  it("shows the server's message when a save is rejected", async () => {
    server.use(
      http.patch("/api/playtime/settings", () =>
        HttpResponse.json(
          {
            error: {
              code: "REQUIRED_NOT_ALLOWED",
              message: "Required activities must belong to an allowed activity type.",
              subdomainIds: ["comm_request"],
            },
          },
          { status: 400 },
        ),
      ),
    );
    renderCard();
    await waitFor(() => expect(screen.getByText("Save Playtime settings")).toBeInTheDocument());
    fireEvent.click(screen.getByText("Save Playtime settings"));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Required activities must belong to an allowed activity type."),
    );
  });
});
