import { describe, expect, it } from "vitest";
import { resolveLapTheme } from "./resolveLapTheme";

describe("resolveLapTheme", () => {
  it("no data → train + default", () => {
    expect(
      resolveLapTheme({
        override: "auto",
        kidPreference: null,
        iaIndependentLevels: [],
      }),
    ).toEqual({ themeId: "train_station", source: "default" });
  });

  it("IA levels [2] → dino + ia_affinity", () => {
    expect(
      resolveLapTheme({
        override: "auto",
        kidPreference: null,
        iaIndependentLevels: [2],
      }),
    ).toEqual({ themeId: "dino_dig", source: "ia_affinity" });
  });

  it("kid train_station beats IA dino", () => {
    expect(
      resolveLapTheme({
        override: "auto",
        kidPreference: "train_station",
        iaIndependentLevels: [3],
      }),
    ).toEqual({ themeId: "train_station", source: "kid_preference" });
  });

  it("override dino_dig beats kid train", () => {
    expect(
      resolveLapTheme({
        override: "dino_dig",
        kidPreference: "train_station",
        iaIndependentLevels: [],
      }),
    ).toEqual({ themeId: "dino_dig", source: "override" });
  });

  it("override auto + null kid + empty IA → train + default", () => {
    expect(
      resolveLapTheme({
        override: "auto",
        kidPreference: null,
        iaIndependentLevels: [],
      }),
    ).toEqual({ themeId: "train_station", source: "default" });
  });

  it("override auto + kid dino → dino + kid_preference", () => {
    expect(
      resolveLapTheme({
        override: "auto",
        kidPreference: "dino_dig",
        iaIndependentLevels: [],
      }),
    ).toEqual({ themeId: "dino_dig", source: "kid_preference" });
  });
});
