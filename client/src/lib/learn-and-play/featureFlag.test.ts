import { describe, expect, it } from "vitest";
import { isLearnAndPlayUiEnabled } from "./featureFlag";

describe("isLearnAndPlayUiEnabled", () => {
  it("is off in production when the Vite flag is unset", () => {
    expect(isLearnAndPlayUiEnabled({ PROD: true })).toBe(false);
    expect(isLearnAndPlayUiEnabled({ PROD: true, VITE_ENABLE_LEARN_AND_PLAY: undefined })).toBe(
      false,
    );
  });

  it("is on in production when the Vite flag is 1 or true", () => {
    expect(isLearnAndPlayUiEnabled({ PROD: true, VITE_ENABLE_LEARN_AND_PLAY: "1" })).toBe(true);
    expect(isLearnAndPlayUiEnabled({ PROD: true, VITE_ENABLE_LEARN_AND_PLAY: "true" })).toBe(true);
  });

  it("defaults off outside production too (PLAY-OFF-1), and 1 turns it on", () => {
    expect(isLearnAndPlayUiEnabled({ PROD: false })).toBe(false);
    expect(isLearnAndPlayUiEnabled({})).toBe(false);
    expect(isLearnAndPlayUiEnabled({ PROD: false, VITE_ENABLE_LEARN_AND_PLAY: "1" })).toBe(true);
  });

  it("can be forced off outside production", () => {
    expect(isLearnAndPlayUiEnabled({ PROD: false, VITE_ENABLE_LEARN_AND_PLAY: "0" })).toBe(false);
    expect(isLearnAndPlayUiEnabled({ PROD: false, VITE_ENABLE_LEARN_AND_PLAY: "false" })).toBe(
      false,
    );
  });

  it("treats an invalid value as off outside production (S3-1)", () => {
    expect(isLearnAndPlayUiEnabled({ PROD: false, VITE_ENABLE_LEARN_AND_PLAY: "maybe" })).toBe(false);
  });
});
