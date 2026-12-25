import { describe, expect, it } from "vitest";
import { isUiRefreshEnabled } from "./uiRefreshFlag";

describe("uiRefresh flag (docs/UI_REFRESH.md)", () => {
  it("is off in a production build unless explicitly on", () => {
    expect(isUiRefreshEnabled({ PROD: true })).toBe(false);
    expect(isUiRefreshEnabled({ PROD: true, VITE_ENABLE_UI_REFRESH: "maybe" })).toBe(false);
    expect(isUiRefreshEnabled({ PROD: true, VITE_ENABLE_UI_REFRESH: "1" })).toBe(true);
  });

  it("keeps the development default (on) outside production, and an explicit off wins", () => {
    expect(isUiRefreshEnabled({ PROD: false })).toBe(true);
    expect(isUiRefreshEnabled({ PROD: false, VITE_ENABLE_UI_REFRESH: "0" })).toBe(false);
  });
});
