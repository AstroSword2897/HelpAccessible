/**
 * V1-REQ-1 (A-17, v1_intel §7.6): caregiver free text is pseudonymised before it can leave the server.
 * docs/backlog/V1-REQ-1-ai-analysis-rag-mail-required.md
 */
import { describe, expect, it } from "vitest";
import { pseudonymise } from "./pseudonymise";

const names = { child: "Ada Lovelace", caregiver: "Grace Hopper" };

describe("pseudonymise (A-17)", () => {
  it("replaces each word of the child's and caregiver's names, in any case", () => {
    const out = pseudonymise("ADA loves trains. lovelace family. Grace says Hopper helps.", names);
    expect(out).toBe("[child] loves trains. [child] family. [caregiver] says [caregiver] helps.");
  });

  it("matches whole words only: the name never matches inside another word", () => {
    expect(pseudonymise("Adam and Adaline play with Ada", names)).toBe("Adam and Adaline play with [child]");
  });

  it("leaves names of one or two letters alone (too likely to hit ordinary words)", () => {
    expect(pseudonymise("Jo is at school, so is Al", { child: "Jo", caregiver: "Al B" })).toBe("Jo is at school, so is Al");
  });

  it("removes email addresses, phone numbers and dates", () => {
    const out = pseudonymise(
      "Mail ada.l@example.org or call +1 (555) 123-4567 / 07700 900123. Born 2019-03-04, seen 4/5/2024 and on March 4, 2024.",
      names,
    );
    expect(out).toBe("Mail [email] or call [phone] / [phone]. Born [date], seen [date] and on [date].");
  });

  it("keeps ordinary numbers and health words, which are not direct identifiers", () => {
    expect(pseudonymise("Age 6, 3 seizures since March, uses 20 signs", names)).toBe("Age 6, 3 seizures since March, uses 20 signs");
  });

  it("is idempotent", () => {
    const once = pseudonymise("Ada (ada@x.io) on 2020-01-02 with Grace", names);
    expect(pseudonymise(once, names)).toBe(once);
  });

  it("treats regex characters in names literally", () => {
    expect(pseudonymise("Zoe.* Zoe+ Zoe", { child: "Zoe.*", caregiver: "" })).toBe("[child] Zoe+ Zoe");
  });
});
