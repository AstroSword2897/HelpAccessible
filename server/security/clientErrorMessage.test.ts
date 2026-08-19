/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { clientErrorMessage } from "./clientErrorMessage";

describe("clientErrorMessage", () => {
  it("strips 500 internals", () => {
    expect(clientErrorMessage(500, { message: "ECONNREFUSED 127.0.0.1:5432" })).toBe(
      "Internal Server Error",
    );
  });

  it("keeps intentional 4xx messages", () => {
    expect(clientErrorMessage(400, { message: "Invalid childId" })).toBe("Invalid childId");
  });
});
