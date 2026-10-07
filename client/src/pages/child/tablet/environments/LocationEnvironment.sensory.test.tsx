import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { SensoryControls } from "./LocationEnvironment";
import { LocationEnvironment } from "./LocationEnvironment";

// The card's own particle gate reads the OS preference and Quiet Mode; this file checks what the
// environment hands it, which is where the caregiver's settings come in.
const cardProps = vi.fn();
vi.mock("@/components/learn-and-play/EmbeddedActivityCard", () => ({
  EmbeddedActivityCard: (props: { disableParticles?: boolean; reducedMotion: boolean }) => {
    cardProps(props);
    return <div data-testid="embedded-card" />;
  },
}));
vi.mock("@/services/learn-and-play/completeActivityTrial", () => ({ completeActivityTrial: vi.fn() }));
vi.mock("@/lib/learn-and-play/playtimeRum", () => ({ schedulePlaytimeRum: vi.fn() }));

function openCardWith(sensoryControls: SensoryControls | null, osReducedMotion = false) {
  render(
    <LocationEnvironment
      locationId="train_station"
      childId={1}
      unlockedObjectIds={[]}
      sensoryControls={sensoryControls}
      osReducedMotion={osReducedMotion}
    />,
  );
  fireEvent.click(screen.getByTestId("hotspot-ticket_booth"));
  return cardProps.mock.calls.at(-1)?.[0] as { disableParticles?: boolean; reducedMotion: boolean };
}

describe("LocationEnvironment: caregiver sensory settings reach the activity card", () => {
  beforeEach(() => {
    cardProps.mockClear();
  });

  it("the caregiver's reduced-motion setting turns off particles, not just scene drift", () => {
    const props = openCardWith({ sensoryIntensity: "standard", reducedMotion: true, soundEnabled: true });
    expect(props.reducedMotion).toBe(true);
    expect(props.disableParticles).toBe(true);
  });

  it("the OS reduced-motion preference turns off particles too", () => {
    const props = openCardWith({ sensoryIntensity: "standard", reducedMotion: false, soundEnabled: true }, true);
    expect(props.disableParticles).toBe(true);
  });

  it("calm intensity turns off particles", () => {
    const props = openCardWith({ sensoryIntensity: "calm", reducedMotion: false, soundEnabled: true });
    expect(props.disableParticles).toBe(true);
  });

  it("particles stay on when no setting asks for less motion", () => {
    const props = openCardWith({ sensoryIntensity: "standard", reducedMotion: false, soundEnabled: true });
    expect(props.disableParticles).toBe(false);
  });
});
