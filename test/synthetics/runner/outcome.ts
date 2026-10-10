/**
 * How a synthetic run's raw signals become a verdict (SYN-1 §5). Pure functions, so every rule is
 * unit-tested; e2e/catalog.spec.ts and runner/watch.ts call them.
 */

export type StepErrorKind = "blocked" | "timeout" | "failure";

/** A console entry as the watch recorded it. `url` is the browser's source location, when given. */
export type ConsoleEntry = { source: "console" | "pageerror"; text: string; url?: string };

// The reason phrase in parentheses depends on the protocol: empty over HTTP/2 (staging behind Caddy),
// "Unauthorized" etc. over HTTP/1.1 (local). Match either, so the rules mean the same everywhere.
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
const CHILD_PROFILE_PATH = "/api/child-profile";

/** An HTTP 429 status, not the digits 429 anywhere in a message. */
const RATE_LIMITED = [
  resourceStatus(429),
  /\b429 Too Many Requests\b/i,
  /\bHTTP 429\b/i,
  /Too many authentication/i,
];

const BLOCKED = [
  /UNTESTABLE:/,
  /synthetics lease failed/i,
  /no idle synthetic account/i,
  /reCAPTCHA/i,
  ...RATE_LIMITED,
];

/** Playwright's own per-test deadline. `expect` and locator waits that run out are failures. */
const TEST_DEADLINE = /Test timeout of \d+ms exceeded/i;

/** Expected console errors that never fail a journey. */
export function isAllowlistedConsoleError(text: string): boolean {
  return ALLOWLIST_CONSOLE.some((re) => re.test(text));
}

/** A 404 resource error. */
export function isNotFoundConsoleError(text: string): boolean {
  return NOT_FOUND.test(text);
}

export function isRateLimitedConsoleError(text: string): boolean {
  return RATE_LIMITED.some((re) => re.test(text));
}

/** What a thrown step error means for the verdict. */
export function classifyStepError(message: string): StepErrorKind {
  if (BLOCKED.some((re) => re.test(message))) return "blocked";
  if (TEST_DEADLINE.test(message)) return "timeout";
  return "failure";
}

/**
 * Console errors that should fail the journey. A 404 is expected only for the child-profile
 * endpoint: by its source URL when the browser gives one, otherwise one per child-profile 404
 * response seen. Evaluated when read, so event order doesn't matter.
 */
export function unexpectedConsoleErrors(entries: readonly ConsoleEntry[], childProfile404Responses: number): string[] {
  const isChildProfile404 = (entry: ConsoleEntry) =>
    entry.source === "console" && isNotFoundConsoleError(entry.text) && !!entry.url?.includes(CHILD_PROFILE_PATH);
  // Each child-profile 404 response produces one console error. Errors already tagged with that
  // URL use up their response first; only the responses left over can excuse source-less 404s,
  // so one expected response never hides two errors.
  let allowance = Math.max(0, childProfile404Responses - entries.filter(isChildProfile404).length);
  const unexpected: string[] = [];
  for (const entry of entries) {
    if (entry.source === "pageerror") {
      unexpected.push(entry.text);
      continue;
    }
    if (isAllowlistedConsoleError(entry.text)) continue;
    if (isNotFoundConsoleError(entry.text)) {
      if (entry.url) {
        if (entry.url.includes(CHILD_PROFILE_PATH)) continue;
      } else if (allowance > 0) {
        allowance -= 1;
        continue;
      }
    }
    unexpected.push(entry.text);
  }
  return unexpected;
}

export type ConsoleJudgement = {
  blockedReason: string | null;
  failure: { layer: "console"; expected: string; actual: string } | null;
};

/**
 * Decides what the run's console errors mean once the steps have finished.
 * Errors other than rate limiting are checked first: they fail the run whenever they exceed the
 * allowance, even if a 429 was also seen. A 429 makes the run BLOCKED only when it is the sole
 * problem (no other failure, no blocked reason yet); otherwise it is reported like any other
 * console error.
 */
export function judgeConsoleErrors(input: {
  consoleErrors: readonly string[];
  allowed: number;
  otherFailures: number;
  blockedReason: string | null;
}): ConsoleJudgement {
  const { consoleErrors, allowed, otherFailures, blockedReason } = input;
  const expected = `${allowed} console errors`;
  const others = consoleErrors.filter((text) => !isRateLimitedConsoleError(text));
  if (others.length > allowed) {
    return { blockedReason, failure: { layer: "console", expected, actual: others.slice(0, 5).join(" | ") } };
  }
  const rateLimited = others.length < consoleErrors.length;
  if (rateLimited && !blockedReason && otherFailures === 0) {
    return { blockedReason: "authentication blocked (429 / rate limit)", failure: null };
  }
  if (consoleErrors.length > allowed) {
    return { blockedReason, failure: { layer: "console", expected, actual: consoleErrors.slice(0, 5).join(" | ") } };
  }
  return { blockedReason, failure: null };
}
