import type { Response } from "express";

/**
 * Writes an internal service's reply to the browser, keeping its status (VERIFY-7).
 * JSON goes out as JSON. Anything else goes out as text/plain, never as Express's default
 * text/html, so an upstream error page or a misbehaving service can't render HTML on AuXel's origin.
 *
 * The type is decided from the body on purpose, not from the upstream Content-Type: the browser
 * should never get a type an internal service chose. A body that parses as JSON is re-serialised
 * by res.json (so it can't carry markup outside JSON strings); everything else is plain text. No
 * upstream header is copied, and helmet's X-Content-Type-Options: nosniff (server/index.ts) stops
 * the browser second-guessing text/plain.
 */
export function relayUpstreamBody(res: Response, status: number, text: string): void {
  res.status(status);
  if (!text) {
    res.end();
    return;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    res.type("text/plain; charset=utf-8").send(text);
    return;
  }
  res.json(parsed);
}
