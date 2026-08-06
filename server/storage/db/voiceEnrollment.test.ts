import { describe, expect, it } from "vitest";
import { buildVoiceEnrollmentSnapshot } from "./voiceEnrollment";

describe("buildVoiceEnrollmentSnapshot", () => {
  it("returns null when a profile has no voice state", () => {
    expect(buildVoiceEnrollmentSnapshot(4, { icons: {} })).toBeNull();
  });

  it("normalizes a complete legacy enrollment", () => {
    const snapshot = buildVoiceEnrollmentSnapshot(7, {
      icons: {},
      voice: {
        caregiverConsentAt: "2026-08-05T18:30:00.000Z",
        enrollmentStatus: "uploaded",
        referenceAudioUrl: " /api/voice/sample/7 ",
        ttsMode: "server",
        enrollmentId: " enrollment-7 ",
        enrollmentClipCount: 4,
        defaultTone: "warm",
      },
    });

    expect(snapshot).toEqual({
      childId: 7,
      caregiverConsentAt: new Date("2026-08-05T18:30:00.000Z"),
      enrollmentStatus: "uploaded",
      referenceAudioUrl: "/api/voice/sample/7",
      ttsMode: "server",
      enrollmentId: "enrollment-7",
      enrollmentClipCount: 4,
      defaultTone: "warm",
    });
  });

  it("uses safe defaults for incomplete or invalid legacy values", () => {
    const snapshot = buildVoiceEnrollmentSnapshot(9, {
      icons: {},
      voice: {
        caregiverConsentAt: "not-a-date",
        enrollmentClipCount: 0,
        referenceAudioUrl: "",
        enrollmentId: null,
      },
    });

    expect(snapshot).toMatchObject({
      childId: 9,
      caregiverConsentAt: null,
      enrollmentStatus: "none",
      referenceAudioUrl: null,
      ttsMode: "browser",
      enrollmentId: null,
      enrollmentClipCount: null,
      defaultTone: null,
    });
  });
});
