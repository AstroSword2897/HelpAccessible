import type { Page, Response } from "@playwright/test";
import { unexpectedConsoleErrors, type ConsoleEntry } from "./outcome";

export { isAllowlistedConsoleError, isNotFoundConsoleError } from "./outcome";

export type JourneyWatch = {
  http5xx: Array<{ url: string; status: number }>;
  /** Console errors that should fail the journey, worked out when read (see outcome.ts). */
  readonly consoleErrors: string[];
};

/** Records what the browser reports during a journey; the rules for what counts live in outcome.ts. */
export function attachJourneyWatch(page: Page): JourneyWatch {
  const http5xx: Array<{ url: string; status: number }> = [];
  const entries: ConsoleEntry[] = [];
  let childProfile404Responses = 0;

  page.on("pageerror", (err) => {
    entries.push({ source: "pageerror", text: err.message });
  });
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    entries.push({ source: "console", text: msg.text(), url: msg.location()?.url || undefined });
  });
  page.on("response", (res: Response) => {
    if (res.status() >= 500) http5xx.push({ url: res.url(), status: res.status() });
    if (res.status() === 404 && res.url().includes("/api/child-profile")) childProfile404Responses += 1;
  });

  return {
    http5xx,
    get consoleErrors() {
      return unexpectedConsoleErrors(entries, childProfile404Responses);
    },
  };
}
