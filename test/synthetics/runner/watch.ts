import type { Page, Response } from "@playwright/test";

export type JourneyWatch = {
  http5xx: Array<{ url: string; status: number }>;
  consoleErrors: string[];
};

const ALLOWLIST_CONSOLE = [
  /Download the React DevTools/i,
  // React Query bootstrap on public routes before a session cookie exists.
  /Failed to load resource: the server responded with a status of 401 \(\)/,
  // Child-mode and AuthZ denials are expected on caregiver GETs while /child is active.
  /Failed to load resource: the server responded with a status of 403 \(\)/,
];

export function attachJourneyWatch(page: Page): JourneyWatch {
  const watch: JourneyWatch = { http5xx: [], consoleErrors: [] };
  let pendingChildProfile404 = 0;

  page.on("pageerror", (err) => {
    watch.consoleErrors.push(err.message);
  });
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (ALLOWLIST_CONSOLE.some((re) => re.test(text))) return;
    if (/404 \(\)/.test(text) && pendingChildProfile404 > 0) {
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
