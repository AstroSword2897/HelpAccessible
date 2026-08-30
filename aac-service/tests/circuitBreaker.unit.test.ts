import { describe, expect, it } from "vitest";
import { CircuitBreaker } from "../src/circuitBreaker";

describe("CircuitBreaker", () => {
  it("opens after five failures and closes after success", () => {
    const b = new CircuitBreaker(5, 30_000);
    for (let i = 0; i < 5; i++) b.failure();
    expect(b.open).toBe(true);
    b.success();
    expect(b.open).toBe(false);
  });
});
