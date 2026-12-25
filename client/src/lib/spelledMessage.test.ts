import { describe, expect, it } from "vitest";
import { appendSpelledLetter, appendSpelledSpace } from "./spelledMessage";

describe("spelledMessage (V1-6 §3.4)", () => {
  it("adds letters in lower case", () => {
    expect(["C", "A", "T"].reduce(appendSpelledLetter, "")).toBe("cat");
  });

  it("Space adds one space after a word", () => {
    expect(appendSpelledSpace("cat")).toBe("cat ");
  });

  it("Space never adds a leading space or a second space", () => {
    expect(appendSpelledSpace("")).toBe("");
    expect(appendSpelledSpace("cat ")).toBe("cat ");
  });
});
