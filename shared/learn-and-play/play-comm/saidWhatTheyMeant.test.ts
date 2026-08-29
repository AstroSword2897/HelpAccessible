import { describe, expect, it } from "vitest";
import {
  assertSaidWhatTheyMeantIsolated,
  SAID_WHAT_THEY_MEANT_COMPOSITE_BLOCKLIST,
} from "./saidWhatTheyMeant";

describe("Said What They Meant isolation", () => {
  it("refuses composite score keys on ratings", () => {
    expect(SAID_WHAT_THEY_MEANT_COMPOSITE_BLOCKLIST).toEqual(["GR", "SDI", "LPI", "DCS", "CI", "CS"]);
    expect(() =>
      assertSaidWhatTheyMeantIsolated({
        compositeInputs: { saidWhatTheyMeant: "yes" },
      }),
    ).toThrow(/must not enter composite/);
  });
});
