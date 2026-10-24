/** @vitest-environment node */
/**
 * OBS-1 §2.4: the request log keeps a response's shape and a few non-personal values, never its content.
 * Fixtures carry synthetic personal data; the test fails if any of it reaches the preview.
 */
import { describe, expect, it } from "vitest";
import { responseLogPreview } from "./responseLogPreview";

const CHILD_NAME = "Zephyrine Fixturechild";
const TALK_WORDS = "banana velvet please";
const EMAIL = "fixture.parent@example.test";
const PERSONAL = [CHILD_NAME, TALK_WORDS, EMAIL, "Zephyrine", "banana"];

const childProfile = {
  id: 42,
  name: CHILD_NAME,
  avatar: "a.png",
  communicationBoard: { icons: { want: TALK_WORDS }, voice: { enrollmentStatus: "none" } },
  caregiver: { email: EMAIL, displayName: CHILD_NAME },
};

const logged = (body: unknown, status: number) => JSON.stringify(responseLogPreview(body, status));

describe("response_preview is an allowlist (OBS-1 §2.4)", () => {
  it("logs none of a child profile's personal data, nested or not", () => {
    const text = logged(childProfile, 200);
    for (const value of PERSONAL) expect(text).not.toContain(value);
  });

  it("keeps the top-level field names, so a log still says what was answered", () => {
    expect(responseLogPreview(childProfile, 200)).toMatchObject({
      fields: ["id", "name", "avatar", "communicationBoard", "caregiver"],
    });
  });

  it("keeps the fixed non-personal values: code, accepted, deduped, schemaVersion", () => {
    expect(responseLogPreview({ accepted: 1, deduped: 0, trialId: "t-1", schemaVersion: 3 }, 201)).toMatchObject({
      accepted: 1,
      deduped: 0,
      schemaVersion: 3,
    });
    expect(responseLogPreview({ code: "ROUTINE_TRIAL_REFUSED", message: "Trials from a routine are not recorded." }, 422))
      .toMatchObject({ code: "ROUTINE_TRIAL_REFUSED", message: "Trials from a routine are not recorded." });
  });

  it("keeps an error's message but never a success's (a 200 message can echo a person's words)", () => {
    expect(responseLogPreview({ message: `Saved ${CHILD_NAME}` }, 200)).not.toHaveProperty("message");
    expect(responseLogPreview({ message: "Profile not found" }, 404)).toMatchObject({ message: "Profile not found" });
  });

  it("logs a list as its length only", () => {
    const text = logged([childProfile, childProfile], 200);
    expect(JSON.parse(text)).toEqual({ items: 2 });
    for (const value of PERSONAL) expect(text).not.toContain(value);
  });

  it("logs a bare value as its type only", () => {
    expect(responseLogPreview(CHILD_NAME, 200)).toEqual({ type: "string" });
  });
});
