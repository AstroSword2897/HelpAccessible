import { describe, expect, it, afterEach } from "vitest";
import { getAppUrl } from "./appUrl";

describe("getAppUrl", () => {
  const original = { ...process.env };

  afterEach(() => {
    process.env = { ...original };
  });

  it("defaults to localhost:3000 when unset", () => {
    delete process.env.PUBLIC_APP_URL;
    delete process.env.APP_URL;
    expect(getAppUrl()).toBe("http://localhost:3000");
  });

  it("prefers PUBLIC_APP_URL and strips trailing slash", () => {
    process.env.PUBLIC_APP_URL = "https://app.example.com/";
    expect(getAppUrl()).toBe("https://app.example.com");
  });
});
