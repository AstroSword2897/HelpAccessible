export type CircuitState = "closed" | "open" | "half_open";

export class CircuitBreaker {
  private failures = 0;
  private openedAt = 0;
  state: CircuitState = "closed";

  constructor(
    private readonly threshold = 5,
    private readonly openMs = 30_000,
  ) {}

  get open(): boolean {
    if (this.state === "open" && Date.now() - this.openedAt >= this.openMs) {
      this.state = "half_open";
      return false;
    }
    return this.state === "open";
  }

  success(): void {
    this.failures = 0;
    this.state = "closed";
  }

  failure(): void {
    this.failures += 1;
    if (this.failures >= this.threshold) {
      this.state = "open";
      this.openedAt = Date.now();
    }
  }
}
