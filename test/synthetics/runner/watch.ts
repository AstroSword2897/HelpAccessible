import type { Page, Response } from "@playwright/test";

export type JourneyWatch = {
  http5xx: Array<{ url: string; status: number }>;
  consoleErrors: string[];
};

// The reason phrase in parentheses depends on the protocol: empty over HTTP/2 (staging behind Caddy),
// "Unauthorized" etc. over HTTP/1.1 (local). Match either, so the allowlist means the same everywhere.
const resourceStatus = (status: number) =>
  new RegExp(`Failed to load resource: the server responded with a status of ${status} \\([^)]*\\)`);

const ALLOWLIST_CONSOLE = [
  /Download the React DevTools/i,
  // React Query bootstrap on public routes before a session cookie exists.
  resourceStatus(401),
  // Child-mode and AuthZ denials are expected on caregiver GETs while /child is active.
  resourceStatus(403),
];
const NOT_FOUND = resourceStatus(404);

/** Expected console errors that never fail a journey. */
export function isAllowlistedConsoleError(text: string): boolean {
  return ALLOWLIST_CONSOLE.some((re) => re.test(text));
}

/** A 404 resource error; tolerated only when a /api/child-profile 404 response was seen first. */
export function isNotFoundConsoleError(text: string): boolean {
  return NOT_FOUND.test(text);
}

export function attachJourneyWatch(page: Page): JourneyWatch {
  const watch: JourneyWatch = { http5xx: [], consoleErrors: [] };
  let pendingChildProfile404 = 0;

  page.on("pageerror", (err) => {
    watch.consoleErrors.push(err.message);
  });
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (isAllowlistedConsoleError(text)) return;
    if (isNotFoundConsoleError(text) && pendingChildProfile404 > 0) {
      pendingChildProfile404 -= 1;
      return;
    }
    watch.consoleErrors.push(text);
  });
  page.on("response", (res: Response) => {
    if (res.status() >= 500) {
      watch.http5xx.push({ url: res.url(), status: res.status() });
    }
    if (res.status() === 404 && res.url().includes("/api/child-profile")) {
      pendingChildProfile404 += 1;
    }
  });

  return watch;
}
