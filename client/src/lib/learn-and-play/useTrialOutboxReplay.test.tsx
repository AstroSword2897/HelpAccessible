/** S5-3: the outbox replays on start, when the network returns, and when the page is visible again. */
import React from "react";
import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { replayOutbox } = vi.hoisted(() => ({ replayOutbox: vi.fn(async () => ({ delivered: 0 })) }));
vi.mock("./offlineQueue", () => ({ replayOutbox }));
const flags = vi.hoisted(() => ({ lapEnabled: true }));
vi.mock("./featureFlag", () => ({ isLearnAndPlayUiEnabled: () => flags.lapEnabled }));

import { LearnAndPlayOutboxReplay } from "./useTrialOutboxReplay";

beforeEach(() => {
  replayOutbox.mockClear();
});

describe("LearnAndPlayOutboxReplay (S5-3)", () => {
  it("replays at start, on online and on visibility", () => {
    flags.lapEnabled = true;
    render(<LearnAndPlayOutboxReplay />);
    expect(replayOutbox).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new Event("online"));
    document.dispatchEvent(new Event("visibilitychange"));

    expect(replayOutbox).toHaveBeenCalledTimes(3);
  });

  it("does nothing when the Learn & Play UI is off", () => {
    flags.lapEnabled = false;
    render(<LearnAndPlayOutboxReplay />);
    window.dispatchEvent(new Event("online"));

    expect(replayOutbox).not.toHaveBeenCalled();
  });
});
