/** @vitest-environment node */
import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { createLogger, createOtelLogDestination } from "./log";

function capture(): { stream: Writable; text: () => string } {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      chunks.push(String(chunk));
      done();
    },
  });
  return { stream, text: () => chunks.join("") };
}

describe("Pino OpenTelemetry log bridge", () => {
  it("forwards the same redacted JSON that it writes to stdout", () => {
    const stdout = capture();
    const emitted: string[] = [];
    const destination = createOtelLogDestination(stdout.stream, (line) => emitted.push(line));
    const logger = createLogger(destination);

    logger.info(
      { event_type: "bridge_test", password: "never-export-this", request_id: "request-safe-123" },
      "bridge check",
    );

    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toBe(stdout.text().trim());
    expect(emitted[0]).not.toContain("never-export-this");
    expect(JSON.parse(emitted[0])).toMatchObject({
      event_type: "bridge_test",
      password: "[Redacted]",
      request_id: "request-safe-123",
      msg: "bridge check",
    });
  });

  it("waits for a complete line before exporting fragmented output", () => {
    const stdout = capture();
    const emitted: string[] = [];
    const destination = createOtelLogDestination(stdout.stream, (line) => emitted.push(line));

    destination.write('{"level":"info",');
    expect(emitted).toEqual([]);
    destination.write('"msg":"complete"}\n');

    expect(emitted).toEqual(['{"level":"info","msg":"complete"}']);
  });
});
