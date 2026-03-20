import { describe, expect, it } from "vitest";
import { voiceSpeakBodySchema } from "./routes";

describe("voiceSpeakBodySchema", () => {
  it("accepts text only", () => {
    const r = voiceSpeakBodySchema.parse({ text: "Hello" });
    expect(r.text).toBe("Hello");
  });

  it("accepts prosody fields", () => {
    const r = voiceSpeakBodySchema.parse({
      text: "Hi",
      speed: 1.1,
      temperature: 0.7,
      lengthPenalty: 1.0,
      repetitionPenalty: 8,
      topK: 40,
      topP: 0.9,
      emotion: "happy",
    });
    expect(r.emotion).toBe("happy");
    expect(r.lengthPenalty).toBe(1);
  });
});
