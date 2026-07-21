import { describe, expect, it } from "vitest";
import { passwordMeetsPolicy, passwordSchema } from "./passwordPolicy";

describe("passwordPolicy", () => {
  it("rejects short passwords", () => {
    expect(passwordMeetsPolicy("Ab1!short")).toBe(false);
    expect(passwordSchema.safeParse("Ab1!short").success).toBe(false);
  });

  it("rejects passwords with fewer than 3 character classes", () => {
    expect(passwordMeetsPolicy("alllowercaseonly")).toBe(false);
    expect(passwordMeetsPolicy("ALLUPPERCASEONLY")).toBe(false);
    expect(passwordMeetsPolicy("alllowercase12")).toBe(false); // lower + digit only
  });

  it("accepts strong passwords", () => {
    expect(passwordMeetsPolicy("Sunflower1!ab")).toBe(true);
    expect(passwordMeetsPolicy("Correct-Horse-Bat2")).toBe(true);
    expect(passwordMeetsPolicy("aaaaBBBB1111")).toBe(true);
  });

  it("enforces max length", () => {
    expect(passwordSchema.safeParse("Aa1!" + "x".repeat(130)).success).toBe(false);
  });
});
