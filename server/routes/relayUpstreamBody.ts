import type { Response } from "express";

/**
 * Writes an internal service's reply to the browser, keeping its status (VERIFY-7).
 * JSON goes out as JSON. Anything else goes out as text/plain, never as Express's default
 * text/html, so an upstream error page or a misbehaving service can't render HTML on AuXel's origin.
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
