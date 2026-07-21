import { describe, expect, it } from "vitest";
import { prepareSpeakableText } from "@shared/pronunciation/prepareSpeakableText";
import { SEED_PRONUNCIATION_EXCEPTIONS } from "@shared/pronunciation/seedExceptions";

const seedMap = Object.fromEntries(
  SEED_PRONUNCIATION_EXCEPTIONS.map((e) => [e.term, e.spoken]),
);

describe("prepareSpeakableText", () => {
  it("respells hard medical words when overrides are provided", () => {
    expect(prepareSpeakableText("I have nausea", seedMap)).toContain("naw zee uh");
    expect(prepareSpeakableText("diarrhea", seedMap)).toBe("dye uh ree uh");
  });

  it("spells out acronyms without overrides", () => {
    expect(prepareSpeakableText("ICU")).toBe("I C U");
    expect(prepareSpeakableText("Need CPR now")).toBe("Need C P R now");
  });

  it("leaves simple phrases mostly intact", () => {
    expect(prepareSpeakableText("I want water")).toBe("I want water");
  });
});
