/**
 * AU-PLAY-02 slice 1b — RH3: GalaxyMap and PlayGalaxyView accept an optional
 * `allowedDomainIds?: readonly string[] | null`:
 *   undefined / null → every domain node renders
 *   []               → no domain nodes
 *   list             → only those domains' nodes render, and they stay selectable
 */
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { DOMAIN_IDS, DOMAINS, type DomainId } from "@shared/learn-and-play";
import { server } from "../../../../test/setup";
import { GalaxyMap } from "./GalaxyMap";
import { PlayGalaxyView } from "./PlayGalaxyView";

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A domain node is a button whose accessible name starts with the domain label. */
function domainNode(id: DomainId) {
  return screen.queryByRole("button", { name: new RegExp(`^${escapeRegExp(DOMAINS[id].label)},`) });
}

function renderedDomainIds(): DomainId[] {
  return DOMAIN_IDS.filter((id) => domainNode(id) !== null);
}

// The prop does not exist yet; cast so the file type-checks before the feature lands.
const GalaxyMapWithAllowed = GalaxyMap as unknown as React.ComponentType<
  React.ComponentProps<typeof GalaxyMap> & { allowedDomainIds?: readonly string[] | null }
>;
const PlayGalaxyViewWithAllowed = PlayGalaxyView as unknown as React.ComponentType<
  React.ComponentProps<typeof PlayGalaxyView> & { allowedDomainIds?: readonly string[] | null }
>;

describe("RH3: GalaxyMap allowedDomainIds", () => {
  it("RH3: allowedDomainIds undefined → all domain nodes render", () => {
    render(<GalaxyMapWithAllowed domains={[]} onSelect={vi.fn()} />);
    expect(renderedDomainIds()).toEqual([...DOMAIN_IDS]);
  });

  it("RH3: allowedDomainIds null (caregiver allows all) → all domain nodes render", () => {
    render(<GalaxyMapWithAllowed domains={[]} onSelect={vi.fn()} allowedDomainIds={null} />);
    expect(renderedDomainIds()).toEqual([...DOMAIN_IDS]);
  });

  it("RH3: allowedDomainIds [] (caregiver allows none) → no domain nodes render", () => {
    render(<GalaxyMapWithAllowed domains={[]} onSelect={vi.fn()} allowedDomainIds={[]} />);
    expect(renderedDomainIds()).toEqual([]);
  });

  it("RH3: a list → only the listed domains' nodes render", () => {
    render(
      <GalaxyMapWithAllowed
        domains={[]}
        onSelect={vi.fn()}
        allowedDomainIds={["communication", "motor"]}
      />,
    );
    expect(renderedDomainIds()).toEqual(["communication", "motor"]);
    expect(domainNode("social")).toBeNull();
    expect(domainNode("learning")).toBeNull();
  });

  it("RH3: allowed nodes stay selectable by click and keyboard", () => {
    const onSelect = vi.fn();
    render(
      <GalaxyMapWithAllowed
        domains={[]}
        onSelect={onSelect}
        allowedDomainIds={["communication", "motor"]}
      />,
    );
    // Precondition: the restriction actually applied.
    expect(domainNode("social")).toBeNull();

    fireEvent.click(domainNode("motor")!);
    expect(onSelect).toHaveBeenLastCalledWith("motor");

    fireEvent.keyDown(domainNode("communication")!, { key: "Enter" });
    expect(onSelect).toHaveBeenLastCalledWith("communication");
  });

  it("RH3: unknown ids in the list are ignored (no phantom nodes, known ones still shown)", () => {
    render(
      <GalaxyMapWithAllowed
        domains={[]}
        onSelect={vi.fn()}
        allowedDomainIds={["self_regulation", "not_a_domain"]}
      />,
    );
    expect(renderedDomainIds()).toEqual(["self_regulation"]);
  });
});

describe("RH3: PlayGalaxyView allowedDomainIds", () => {
  function renderView(allowedDomainIds?: readonly string[] | null) {
    server.use(
      http.get("/api/learn-and-play/stars", () => HttpResponse.json({ childId: 1, balance: 0 })),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const props =
      allowedDomainIds === undefined ? {} : { allowedDomainIds };
    render(
      <QueryClientProvider client={qc}>
        <PlayGalaxyViewWithAllowed childId={1} onSelectDomain={vi.fn()} variant="tablet" {...props} />
      </QueryClientProvider>,
    );
  }

  it("RH3: PlayGalaxyView without allowedDomainIds → all domain nodes render", () => {
    renderView();
    expect(renderedDomainIds()).toEqual([...DOMAIN_IDS]);
  });

  it("RH3: PlayGalaxyView allowedDomainIds null → all domain nodes render", () => {
    renderView(null);
    expect(renderedDomainIds()).toEqual([...DOMAIN_IDS]);
  });

  it("RH3: PlayGalaxyView allowedDomainIds [] → no domain nodes render", () => {
    renderView([]);
    expect(renderedDomainIds()).toEqual([]);
  });

  it("RH3: PlayGalaxyView forwards a list → only those domain nodes render", () => {
    renderView(["social", "play_leisure"]);
    expect(renderedDomainIds()).toEqual(["social", "play_leisure"]);
  });
});
