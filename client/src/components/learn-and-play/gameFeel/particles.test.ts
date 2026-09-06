import { describe, expect, it } from "vitest";
import { MAX_PARTICLES, createParticleBurst } from "./particles";

describe("createParticleBurst", () => {
  it("clamps to MAX_PARTICLES (cannot request 25)", () => {
    expect(createParticleBurst(25)).toHaveLength(MAX_PARTICLES);
    expect(createParticleBurst(100)).toHaveLength(MAX_PARTICLES);
  });

  it("allows zero", () => {
    expect(createParticleBurst(0)).toHaveLength(0);
  });

  it("returns requested count when under cap", () => {
    expect(createParticleBurst(8)).toHaveLength(8);
  });
});
