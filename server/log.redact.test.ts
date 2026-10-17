/** @vitest-environment node */
/**
 * OBS-1 §2.5: the app logger's options redact secrets wherever a log call puts them (headers, credentials,
 * tokens), at the top level and one level down. Uses the real options through createLogger.
 */
import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { createLogger } from "./log";

const SECRETS = ["Bearer fixture-bearer-token-123", "session=fixture-cookie-456", "fixture-password-789", "fixture-token-abc", "fixture-secret-def"];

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

describe("logger redacts secret paths (OBS-1 §2.5)", () => {
  it("redacts authorization and cookie headers, and password, token and secret fields", () => {
    const out = capture();
    const logger = createLogger(out.stream);

    logger.info({ req: { headers: { authorization: SECRETS[0], cookie: SECRETS[1] } } }, "request");
    logger.info({ password: SECRETS[2], token: SECRETS[3], secret: SECRETS[4] }, "top level");
    logger.info({ body: { password: SECRETS[2], token: SECRETS[3], secret: SECRETS[4] } }, "nested");

    const text = out.text();
    for (const secret of SECRETS) expect(text).not.toContain(secret);
    expect(text.match(/\[Redacted\]/g)?.length).toBe(8);
  });

  it("leaves ordinary fields alone", () => {
    const out = capture();
    createLogger(out.stream).info({ event_type: "http_request", status_code: 200 }, "ok");
    expect(JSON.parse(out.text())).toMatchObject({ event_type: "http_request", status_code: 200 });
  });
});
