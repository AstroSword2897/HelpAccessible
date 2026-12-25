/** @vitest-environment node */
import { afterEach, describe, expect, it } from "vitest";
import { isLearnAndPlayEnabled } from "./learnAndPlayEnabled";

describe("isLearnAndPlayEnabled", () => {
  const prev = process.env.ENABLE_LEARN_AND_PLAY;
  const prevNode = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = prevNode;
    if (prev === undefined) delete process.env.ENABLE_LEARN_AND_PLAY;
    else process.env.ENABLE_LEARN_AND_PLAY = prev;
  });

  it("is off in test/dev by default too (PLAY-OFF-1), and ENABLE_LEARN_AND_PLAY=1 turns it on", () => {
    expect(isLearnAndPlayEnabled({ NODE_ENV: "test" })).toBe(false);
    expect(isLearnAndPlayEnabled({ NODE_ENV: "development" })).toBe(false);
    expect(isLearnAndPlayEnabled({ NODE_ENV: "development", ENABLE_LEARN_AND_PLAY: "1" })).toBe(true);
  });

  it("is off in production unless ENABLE_LEARN_AND_PLAY=1", () => {
    expect(isLearnAndPlayEnabled({ NODE_ENV: "production" })).toBe(false);
    expect(isLearnAndPlayEnabled({ NODE_ENV: "production", ENABLE_LEARN_AND_PLAY: "1" })).toBe(
      true,
    );
  });

  it("can be forced off in test", () => {
    expect(isLearnAndPlayEnabled({ NODE_ENV: "test", ENABLE_LEARN_AND_PLAY: "0" })).toBe(false);
  });

  it("treats an invalid value as off outside production (S3-1)", () => {
    expect(isLearnAndPlayEnabled({ NODE_ENV: "development", ENABLE_LEARN_AND_PLAY: "maybe" })).toBe(false);
  });
});
