import { expect, type APIRequestContext, type Page } from "@playwright/test";
import type { SyntheticScenario } from "../../../shared/synthetics/scenario";
import type { Lease } from "../runner/lease";
import { loadSyntheticsRunnerEnv } from "../../../shared/synthetics/env";
import { assertV1Backend, V1_ACTIONS, V1_BACKEND_CHECKS, type V1BackendCheck } from "./v1Journeys";
import { assertFeedbackBackend, FEEDBACK_ACTIONS, FEEDBACK_BACKEND_CHECKS, type FeedbackBackendCheck } from "./feedbackJourneys";
import { unexpectedWarningCodes } from "./recommendationChecks";

/** The PIN the server provisions synthetic accounts with (SYNTHETICS_CAREGIVER_PIN); never hard-coded. */
export const SYNTHETIC_PIN = loadSyntheticsRunnerEnv().caregiverPin;

/**
 * How long to wait for the Playtime tab before calling the journey untestable. The tab follows the adaptive
 * contract's visible modes (ChildTablet.tsx), so a layout that hides Learn and Play has no tab.
 */
const PLAYTIME_TAB_WAIT_MS = 5_000;

export type ActionContext = {
  page: Page;
  request: APIRequestContext;
  baseUrl: string;
  lease: Lease;
  scenario: SyntheticScenario;
  runId: string;
  /** Values one step leaves for a later step or backend check in the same run. */
  scratch: Record<string, unknown>;
};

function untestable(reason: string): never {
  throw new Error(`UNTESTABLE: ${reason}`);
}

async function fillAuthForm(page: Page, email: string, password: string, name?: string): Promise<void> {
  if (name != null) {
    await page.locator("#name").fill(name);
  }
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
}

async function sessionHeaders(ctx: ActionContext): Promise<Record<string, string>> {
  const cookieHeader = (await ctx.page.context().cookies(ctx.baseUrl))
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
  const secret = process.env.SYNTHETICS_SHARED_SECRET?.trim();
  return {
    Cookie: cookieHeader,
    "Content-Type": "application/json",
    ...(secret ? { "X-Synthetic-Secret": secret } : {}),
  };
}

async function getChildId(ctx: ActionContext): Promise<number> {
  const headers = await sessionHeaders(ctx);
  const res = await ctx.request.get(`${ctx.baseUrl}/api/child-profile`, { headers });
  expect(res.ok(), `child-profile ${res.status()}`).toBeTruthy();
  const body = (await res.json()) as { id?: number };
  expect(body.id, "child profile id").toBeGreaterThan(0);
  return body.id as number;
}

async function enterPinDigits(ctx: ActionContext, pin = SYNTHETIC_PIN): Promise<void> {
  for (const digit of pin) {
    await ctx.page.getByRole("button", { name: digit, exact: true }).click();
  }
  await ctx.page.getByRole("button", { name: /Unlock/i }).click();
}

export async function login(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/login");
  await fillAuthForm(ctx.page, ctx.lease.email, ctx.lease.password);
  await ctx.page.getByRole("button", { name: /Sign in/i }).click();
  await ctx.page.waitForURL(/\/(dashboard|welcome|child)/, { timeout: 20_000 });
}

export async function complete_onboarding(ctx: ActionContext): Promise<void> {
  if (!ctx.page.url().includes("/welcome")) {
    await ctx.page.goto("/welcome?setup=1");
  }
  await ctx.page.locator("#caregiver-name").fill("Synthetic Caregiver");
  await ctx.page.locator("#child-name").fill("Synthetic Child");
  await ctx.page.getByRole("checkbox").check();
  await ctx.page.getByRole("button", { name: /Other destinations/i }).click();
  await ctx.page.getByRole("button", { name: /Go to dashboard/i }).click();
  await ctx.page.waitForURL(/\/dashboard/);
}

export async function assert_dashboard(ctx: ActionContext): Promise<void> {
  if (!ctx.page.url().includes("/dashboard")) {
    await ctx.page.goto("/dashboard");
  }
  await expect(ctx.page.getByRole("heading", { name: "Dashboard Overview" })).toBeVisible({ timeout: 20_000 });
}

export async function set_parental_pin(ctx: ActionContext): Promise<void> {
  const headers = await sessionHeaders(ctx);
  const put = await ctx.request.put(`${ctx.baseUrl}/api/parental-controls/pin`, {
    headers,
    data: { pin: SYNTHETIC_PIN },
  });
  expect(put.ok(), `set PIN ${put.status()} ${await put.text()}`).toBeTruthy();
}

export async function enable_pin_lock(ctx: ActionContext): Promise<void> {
  const headers = await sessionHeaders(ctx);
  const patch = await ctx.request.patch(`${ctx.baseUrl}/api/parental-controls`, {
    headers,
    data: { pinLockEnabled: true },
  });
  expect(patch.ok(), `enable pin lock ${patch.status()} ${await patch.text()}`).toBeTruthy();
}

export async function exit_child_mode(ctx: ActionContext): Promise<void> {
  const headers = await sessionHeaders(ctx);
  const statusRes = await ctx.request.get(`${ctx.baseUrl}/api/child-mode/status`, { headers });
  if (!statusRes.ok()) return;
  const status = (await statusRes.json()) as { active?: boolean };
  if (!status.active) return;

  const withPin = await ctx.request.post(`${ctx.baseUrl}/api/child-mode/exit`, {
    headers,
    data: { pin: SYNTHETIC_PIN },
  });
  if (withPin.ok()) return;
  const withoutPin = await ctx.request.post(`${ctx.baseUrl}/api/child-mode/exit`, {
    headers,
    data: {},
  });
  expect(
    withoutPin.ok(),
    `exit child mode ${withPin.status()}/${withoutPin.status()} ${await withoutPin.text()}`,
  ).toBeTruthy();
}

async function clearScreenTime(ctx: ActionContext): Promise<void> {
  const headers = await sessionHeaders(ctx);
  const childId = await getChildId(ctx);
  const res = await ctx.request.put(`${ctx.baseUrl}/api/child-profile`, {
    headers,
    data: {
      childId,
      screenTimeSettings: { enabled: false, dailyLimitMinutes: null, windowStart: null, windowEnd: null },
    },
  });
  expect(res.ok(), `clear screen time ${res.status()} ${await res.text()}`).toBeTruthy();
}

export async function open_tablet(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/child");
  await expect(ctx.page.getByRole("button", { name: "Talk" })).toBeVisible({ timeout: 20_000 });
}

export async function tap_core_intent(ctx: ActionContext): Promise<void> {
  await open_tablet(ctx);
  const tile = ctx.page.getByRole("button", { name: "Yes", exact: true }).first();
  await expect(tile).toBeVisible({ timeout: 20_000 });
  await tile.click();
}

/**
 * V1-3: the six core support words are on Talk and work without Learn & Play. Taps All done (a
 * communication word: saved as a session log) and Stop (a support request: neutral options), then
 * Keep going, which must leave the child on Talk. Fails if any tap reaches /api/play-comm. Stop waits out the V1-6
 * tap gap (its button is aria-disabled for 2.5 s after All done).
 */
export async function use_talk_support_words(ctx: ActionContext): Promise<void> {
  const playComm: string[] = [];
  const onRequest = (req: { url(): string }) => {
    if (new URL(req.url()).pathname.startsWith("/api/play-comm")) playComm.push(req.url());
  };
  ctx.page.on("request", onRequest);
  try {
    await open_tablet(ctx);
    const row = ctx.page.getByRole("group", { name: "Say it fast" });
    await expect(row.getByRole("button")).toHaveText(["Help", "Break", "Stop", "No", "More time", "All done"], {
      timeout: 20_000,
    });
    const logged = ctx.page.waitForResponse(
      (res) => res.url().endsWith("/api/session-logs") && res.request().method() === "POST" && res.status() === 201,
      { timeout: 20_000 },
    );
    await row.getByRole("button", { name: "All done" }).click();
    await logged;
    await expect(row.getByRole("button", { name: "Stop" })).toBeEnabled({ timeout: 20_000 });
    await row.getByRole("button", { name: "Stop" }).click();
    const options = ctx.page.getByRole("dialog", { name: "What next?" });
    await options.getByRole("button", { name: "Keep going" }).click();
    await expect(options).toHaveCount(0);
    await expect(ctx.page).toHaveURL(/\/child/);
    await expect(row).toBeVisible();
    expect(playComm, "Talk support words must not call /api/play-comm").toEqual([]);
  } finally {
    ctx.page.off("request", onRequest);
  }
}

/**
 * S3-1 exit criterion (docs/v1_intel §12 Phase 5): with Learn & Play released off, the excluded
 * feature is unreachable by API, deep link and tablet UI, and an included feature (Talk) still works.
 * On a build where Learn & Play is on, the journey can't check exclusion and says so (blocked).
 */
export async function assert_v1_exclusions(ctx: ActionContext): Promise<void> {
  const headers = await sessionHeaders(ctx);
  const config = await ctx.request.get(`${ctx.baseUrl}/api/learn-and-play/config`, { headers });
  if (config.ok()) untestable("Learn & Play is on in this environment; V1 exclusion can't be checked");
  for (const path of ["/api/learn-and-play/config", "/api/play-comm/support-plans/1", "/api/playtime/session/status"]) {
    const res = await ctx.request.get(`${ctx.baseUrl}${path}`, { headers });
    expect(res.status(), `${path} must be disabled`).toBe(404);
    expect(((await res.json()) as { error?: { code?: string } }).error?.code, path).toBe("FEATURE_DISABLED");
  }
  // Every /play link is behind the gate (3.10 G-2). What a child sees there must lead back to Talk: the way out is
  // part of the exclusion, so a gate is never a dead end for communication.
  for (const path of ["/play", "/play/routine"]) {
    await ctx.page.goto(path);
    await expect(ctx.page.getByRole("heading", { name: "Games are not on right now" })).toBeVisible({ timeout: 20_000 });
  }
  await ctx.page.getByRole("link", { name: "Go to Talk" }).click();
  await expect(ctx.page.getByRole("button", { name: "Talk" })).toBeVisible({ timeout: 20_000 });
  await expect(ctx.page.getByRole("button", { name: "Playtime" })).toHaveCount(0);
  await open_tablet(ctx);
  await expect(ctx.page.getByRole("button", { name: "Playtime" })).toHaveCount(0);
  const tile = ctx.page.getByRole("button", { name: "Yes", exact: true }).first();
  await expect(tile).toBeVisible({ timeout: 20_000 });
  const logged = ctx.page.waitForResponse(
    (res) => res.url().endsWith("/api/session-logs") && res.request().method() === "POST" && res.status() === 201,
    { timeout: 20_000 },
  );
  await tile.click();
  await logged;
}

/**
 * S5-2 / Step 5 (offline criteria 2 and 4): with the network off, Talk still works and the child sees
 * no error; the taps wait on the device and reach the server once the network is back.
 */
export async function use_talk_offline_then_sync(ctx: ActionContext): Promise<void> {
  const queueLength = () =>
    // The queue is per child (S5-1 §7): count every child's queue on this device.
    ctx.page.evaluate(() =>
      Object.keys(localStorage)
        .filter((key) => key.startsWith("auxel_tablet_event_queue_v2:"))
        .reduce((total, key) => total + (JSON.parse(localStorage.getItem(key) ?? "[]") as unknown[]).length, 0),
    );
  await open_tablet(ctx);
  const row = ctx.page.getByRole("group", { name: "Say it fast" });
  await expect(row).toBeVisible({ timeout: 20_000 });
  await expect.poll(queueLength, { timeout: 20_000 }).toBe(0);
  const tappedAt = new Date().toISOString();

  await ctx.page.context().setOffline(true);
  await row.getByRole("button", { name: "No" }).click();
  await expect(row.getByRole("button", { name: "All done" })).toBeEnabled();
  await row.getByRole("button", { name: "All done" }).click();
  await expect.poll(queueLength, { timeout: 5_000 }).toBeGreaterThanOrEqual(2);
  await expect(ctx.page.getByText("Unable to save progress")).toHaveCount(0);

  await ctx.page.context().setOffline(false);
  await expect.poll(queueLength, { timeout: 30_000 }).toBe(0);

  await exit_child_mode(ctx);
  const childId = await getChildId(ctx);
  const res = await ctx.request.get(
    `${ctx.baseUrl}/api/tablet/events?childId=${childId}&eventType=communication_tap&limit=50`,
    { headers: await sessionHeaders(ctx) },
  );
  expect(res.ok(), `tablet events ${res.status()}`).toBeTruthy();
  const rows = (await res.json()) as { occurredAt: string; payload: { text?: string } }[];
  const delivered = rows.filter((r) => r.occurredAt >= tappedAt).map((r) => r.payload.text);
  expect(delivered).toEqual(expect.arrayContaining(["No", "All done"]));
}

export async function double_tap_core_intent(ctx: ActionContext): Promise<void> {
  await open_tablet(ctx);
  const tile = ctx.page.getByRole("button", { name: "Yes", exact: true }).first();
  await expect(tile).toBeVisible({ timeout: 20_000 });
  await tile.click();
  await tile.click();
  await ctx.page.reload();
  await expect(ctx.page.getByRole("button", { name: "Talk" })).toBeVisible({ timeout: 20_000 });
}

/**
 * Configuration → Pronunciation exceptions: add a fix for a word, see it listed, then delete it so the pool account
 * keeps no residue. (The tablet's in-context Yes/Fix prompt is never offered in child mode since AUTHZ-1 F-4, and
 * opening the tablet always enters child mode, so pronunciation is a caregiver setting here.)
 */
export async function add_and_remove_pronunciation_fix(ctx: ActionContext): Promise<void> {
  await exit_child_mode(ctx);
  await ctx.page.goto("/dashboard/config");
  // The panel is the box holding both its heading and its "Add fix" button (the innermost box with the heading is
  // only the title block).
  const panel = ctx.page
    .locator("div")
    .filter({ has: ctx.page.getByRole("heading", { name: "Pronunciation exceptions" }) })
    .filter({ has: ctx.page.getByRole("button", { name: "Add fix" }) })
    .last();
  await expect(panel).toBeVisible({ timeout: 20_000 });
  const term = `synword${Date.now().toString(36)}`;
  await panel.getByPlaceholder("Word").fill(term, { timeout: 20_000 });
  await panel.getByPlaceholder("Sounds like").fill("sin word", { timeout: 20_000 });
  const saved = ctx.page.waitForResponse((r) => r.url().includes("/pronunciation") && r.request().method() === "POST", { timeout: 20_000 });
  await panel.getByRole("button", { name: "Add fix" }).click();
  expect((await saved).ok(), "pronunciation fix saved").toBeTruthy();
  const row = panel.getByRole("listitem").filter({ hasText: term });
  await expect(row).toBeVisible({ timeout: 20_000 });
  await row.getByRole("button", { name: `Delete ${term}` }).click();
  await expect(row).toHaveCount(0, { timeout: 20_000 });
}

export async function assert_logs_row(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/dashboard/analytics");
  await expect(ctx.page.getByRole("heading", { name: "Activity Logs" })).toBeVisible({ timeout: 20_000 });
  await expect(
    ctx.page.getByText(/Said something on Talk|Yes/i).first(),
  ).toBeVisible({ timeout: 20_000 });
}

export async function open_settings(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/dashboard/account");
  await expect(ctx.page.getByRole("heading", { name: "Your account" })).toBeVisible({ timeout: 20_000 });
}

export async function logout(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/dashboard/account");
  await ctx.page.getByRole("button", { name: /Sign out/i }).click();
  await ctx.page.waitForURL(/\/(login)?$|\/$/);
}

export async function open_configuration(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/dashboard/config");
  await expect(ctx.page.getByRole("heading", { name: "Configuration" })).toBeVisible({ timeout: 20_000 });
}

export async function save_config_theme(ctx: ActionContext): Promise<void> {
  await open_configuration(ctx);
  const calm = ctx.page.locator('input[name="theme"][value="calm"]');
  const nextTheme = (await calm.isChecked()) ? "Playful" : "Calm";
  await ctx.page.getByText(nextTheme, { exact: true }).click();
  await ctx.page.getByRole("button", { name: /Save Configuration/i }).click();
  await expect(ctx.page.getByRole("heading", { name: "Configuration" })).toBeVisible({ timeout: 20_000 });
  await ctx.page.reload();
  await expect(ctx.page.getByRole("heading", { name: "Configuration" })).toBeVisible({ timeout: 20_000 });
}

export async function set_parental_pin_from_config(ctx: ActionContext): Promise<void> {
  await open_configuration(ctx);
  await ctx.page.getByPlaceholder("New PIN (4-6 digits)").fill(SYNTHETIC_PIN);
  await ctx.page.getByPlaceholder("Confirm PIN").fill(SYNTHETIC_PIN);
  await ctx.page.getByRole("button", { name: /Set PIN|Change PIN/i }).click();
  await expect(ctx.page.getByText(/A PIN is set on your account/i)).toBeVisible({ timeout: 15_000 });
  await enable_pin_lock(ctx);
}

export async function open_playtime_tab(ctx: ActionContext): Promise<void> {
  await open_tablet(ctx);
  const playtime = ctx.page.getByRole("button", { name: "Playtime" });
  const shown = await playtime.waitFor({ state: "visible", timeout: PLAYTIME_TAB_WAIT_MS }).then(
    () => true,
    () => false,
  );
  if (!shown) untestable("no Playtime tab on the tablet (the adaptive layout hides Learn and Play)");
  await playtime.click();
  // The tab opens the My World panel; the older galaxy and resting views are still accepted.
  const myWorld = ctx.page.getByRole("heading", { name: "My World" });
  const galaxy = ctx.page.getByRole("heading", { name: "Playtime" });
  const resting = ctx.page.getByRole("heading", { name: "Play is resting" });
  await expect(myWorld.or(galaxy).or(resting).first()).toBeVisible({ timeout: 20_000 });
}

export async function open_assessment(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/assessment");
  await expect(ctx.page.getByRole("heading", { name: "Skill assessment" })).toBeVisible({ timeout: 20_000 });
  await expect(ctx.page.getByRole("button", { name: /Start questionnaire/i })).toBeVisible();
}

export async function submit_abc_entry(ctx: ActionContext): Promise<void> {
  const headers = await sessionHeaders(ctx);
  const childId = await getChildId(ctx);
  const marker = `synthetic-abc-${ctx.runId.slice(0, 8)}`;
  const created = await ctx.request.post(`${ctx.baseUrl}/api/behavior-events`, {
    headers,
    data: {
      childId,
      antecedent: "Transition to tablet",
      behavior: marker,
      consequence: "Caregiver waited",
      severity: "medium",
      occurredAt: new Date().toISOString(),
    },
  });
  expect(created.ok() || created.status() === 201, `abc create ${created.status()} ${await created.text()}`).toBeTruthy();
  await ctx.page.goto("/dashboard/abc-log");
  await expect(ctx.page.getByRole("heading", { name: "ABC quick log" })).toBeVisible({ timeout: 20_000 });
  await expect(
    ctx.page.locator("section").filter({ hasText: "Recent ABC entries" }).getByText(marker),
  ).toBeVisible({ timeout: 20_000 });
}

export async function open_visit_packet(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/dashboard/visit-packet");
  await expect(ctx.page.getByRole("heading", { name: /Visit packet for clinician handoff/i })).toBeVisible({
    timeout: 20_000,
  });
  await expect(ctx.page.getByRole("button", { name: /Print \/ Save as PDF/i })).toBeVisible();
}

export async function open_voice_analytics(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/dashboard/voice-analytics");
  await expect(ctx.page.getByRole("heading", { name: "Voice Analytics" })).toBeVisible({ timeout: 20_000 });
}

export async function open_adaptive(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/dashboard/adaptive");
  await expect(ctx.page.getByRole("heading", { name: "Adaptive Engine" })).toBeVisible({ timeout: 20_000 });
}

export async function open_diagnose(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/dashboard/diagnose");
  await expect(ctx.page.getByRole("heading", { name: /Care guidance/i })).toBeVisible({ timeout: 20_000 });
}

export async function open_team_section(ctx: ActionContext): Promise<void> {
  await open_settings(ctx);
  const heading = ctx.page.getByRole("heading", { name: /invite therapist/i });
  await heading.scrollIntoViewIfNeeded();
  await expect(heading).toBeVisible({ timeout: 20_000 });
  await expect(ctx.page.getByRole("button", { name: /Send invite/i })).toBeVisible();
}

export async function assert_caregiver_therapist_route_redirects(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/dashboard/therapist");
  await expect(ctx.page.getByRole("heading", { name: "Dashboard Overview" })).toBeVisible({ timeout: 20_000 });
}

export async function submit_forgot_password(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/forgot-password");
  await expect(ctx.page.getByRole("heading", { name: "Forgot password" })).toBeVisible({ timeout: 20_000 });
  await ctx.page.locator("#email").fill(ctx.lease.email);
  const answer = ctx.page.waitForResponse((r) => r.url().endsWith("/api/auth/forgot-password") && r.request().method() === "POST");
  await ctx.page.getByRole("button", { name: /Send verification code/i }).click();
  const res = await answer;
  // SYN-2: the server refuses (503) when no mail transport is configured; that is BLOCKED, not a failure.
  if (res.status() === 503) {
    const body = (await res.json().catch(() => ({}))) as { deliveryStatus?: string };
    if (body.deliveryStatus === "service_unavailable") untestable("email delivery is not configured in this environment");
  }
  await expect(ctx.page.getByText(/Enter the code sent to/i)).toBeVisible({ timeout: 20_000 });
}

export async function open_learn_and_play(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/dashboard/learn-and-play");
  // Exact: "Learn & Play" would also match the "Learn & Play is not available" heading.
  const available = ctx.page.getByRole("heading", { name: "Learn & Play", exact: true });
  const unavailable = ctx.page.getByRole("heading", { name: "Learn & Play is not available" });
  await expect(available.or(unavailable)).toBeVisible({ timeout: 20_000 });
  if (await available.isVisible().catch(() => false)) {
    await expect(ctx.page.getByText("Playtime theme")).toBeVisible();
  }
}

export async function tap_fast_support_break(ctx: ActionContext): Promise<void> {
  await open_playtime_tab(ctx);
  const headerBreak = ctx.page.getByTestId("learner-break");
  const tray = ctx.page.getByTestId("fast-support-tray");
  const hasChrome = (await headerBreak.isVisible().catch(() => false)) || (await tray.isVisible().catch(() => false));
  if (!hasChrome) {
    untestable("play-comm Fast Support chrome is not enabled on this build");
  }
  if (await headerBreak.isVisible().catch(() => false)) {
    await headerBreak.click();
  } else {
    await ctx.page.getByRole("button", { name: "Break" }).first().click();
  }
  await expect(ctx.page).toHaveURL(/\/child/, { timeout: 10_000 });
}

export async function enable_zero_minute_screen_time(ctx: ActionContext): Promise<void> {
  const headers = await sessionHeaders(ctx);
  const childId = await getChildId(ctx);
  const res = await ctx.request.put(`${ctx.baseUrl}/api/child-profile`, {
    headers,
    data: {
      childId,
      screenTimeSettings: { enabled: true, dailyLimitMinutes: 0, windowStart: null, windowEnd: null },
    },
  });
  expect(res.ok(), `enable screen time ${res.status()} ${await res.text()}`).toBeTruthy();
}

/**
 * V1-1 end-to-end check of the locked tablet against a real server and browser.
 * Intended function: with a zero-minute daily cap, prove that (1) the lock banner shows,
 * (2) Playtime is hidden, (3) Talk still works — a tile tap is saved as a session log (201) —
 * and (4) the caregiver PIN unlock and +15 minutes still lift the lock. Overall: this is the
 * locked-state journey for the problem "a screen-time lock must never take Talk away".
 */
export async function assert_screen_time_locked_and_grant(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/child");
  // V1-1: the lock is a banner above Talk, not a replacement for it.
  const banner = ctx.page.getByRole("region", { name: "Screen time" });
  await expect(banner.getByText("Playtime is done for today")).toBeVisible({ timeout: 20_000 });
  await expect(ctx.page.getByRole("button", { name: "Playtime" })).toHaveCount(0);
  const tile = ctx.page.getByRole("button", { name: "Yes", exact: true }).first();
  await expect(tile).toBeVisible({ timeout: 20_000 });
  const logged = ctx.page.waitForResponse(
    (res) => res.url().endsWith("/api/session-logs") && res.request().method() === "POST" && res.status() === 201,
    { timeout: 20_000 },
  );
  await tile.click();
  await logged;
  await banner.getByRole("button", { name: /Caregiver unlock/i }).click();
  await enterPinDigits(ctx);
  await ctx.page.getByRole("button", { name: /\+15 more minutes/i }).click();
  await expect(ctx.page.getByRole("button", { name: "Talk" })).toBeVisible({ timeout: 20_000 });
  await exit_child_mode(ctx);
  await clearScreenTime(ctx);
}

export async function assert_a11y_login_labels(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/login");
  await expect(ctx.page.locator("label[for='email']")).toHaveText(/Email address/i);
  await expect(ctx.page.locator("#email")).toBeVisible();
  await expect(ctx.page.locator("label[for='password']")).toHaveText(/Password/i);
  await ctx.page.keyboard.press("Tab");
}

export async function assert_talk_tile_accessible_name(ctx: ActionContext): Promise<void> {
  await open_tablet(ctx);
  await expect(ctx.page.getByRole("button", { name: "Yes", exact: true }).first()).toBeVisible();
}

export async function assert_unauthenticated_dashboard_redirect(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/dashboard");
  await ctx.page.waitForURL(/\/login/, { timeout: 20_000 });
  await expect(ctx.page.getByRole("heading", { name: /Sign in/i })).toBeVisible();
}

export async function assert_child_mode_locked(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/dashboard/config");
  await expect(ctx.page.getByText("A child is using this tablet")).toBeVisible({ timeout: 20_000 });
}

export async function assertBackend(ctx: ActionContext, kind: string): Promise<void> {
  const headers = await sessionHeaders(ctx);
  if (kind === "auth_me") {
    const res = await ctx.request.get(`${ctx.baseUrl}/api/auth/me`, { headers });
    expect(res.ok(), `auth/me ${res.status()}`).toBeTruthy();
    return;
  }
  if (kind === "child_profile_exists") {
    await getChildId(ctx);
    return;
  }
  if (kind === "session_logs_nonempty") {
    const childId = await getChildId(ctx);
    const res = await ctx.request.get(`${ctx.baseUrl}/api/session-logs?childId=${childId}&limit=20`, { headers });
    expect(res.ok(), `session-logs ${res.status()}`).toBeTruthy();
    const logs = (await res.json()) as unknown[];
    expect(logs.length).toBeGreaterThan(0);
    return;
  }
  if (kind === "behavior_recommendations_ok") {
    const childId = await getChildId(ctx);
    const res = await ctx.request.get(
      `${ctx.baseUrl}/api/behavior/recommendations?childId=${childId}&windowDays=28&trace=1`,
      { headers },
    );
    expect(res.ok(), `behavior/recommendations ${res.status()}`).toBeTruthy();
    const body = (await res.json()) as {
      clinicianReviewRequired?: boolean;
      engineTrace?: {
        clinicianReviewRequired?: boolean;
        warnings?: string[];
        stageDurationsMs?: { b1_metrics?: number; b1_windowing?: number };
      };
      metricsDigest?: { severityCounts?: { low: number; medium: number; high: number } };
    };
    expect(typeof body.clinicianReviewRequired).toBe("boolean");
    expect(body.engineTrace?.clinicianReviewRequired).toBe(body.clinicianReviewRequired);
    expect(typeof body.engineTrace?.stageDurationsMs?.b1_metrics).toBe("number");
    expect(typeof body.engineTrace?.stageDurationsMs?.b1_windowing).toBe("number");
    // The engine's own list (shared/behavior/engine/warningCodes.ts): a copy here went stale on 2026-11-16.
    expect(unexpectedWarningCodes(body.engineTrace?.warnings ?? []), "unexpected warning codes").toEqual([]);
    if (body.metricsDigest?.severityCounts) {
      expect(body.metricsDigest.severityCounts).toMatchObject({
        low: expect.any(Number),
        medium: expect.any(Number),
        high: expect.any(Number),
      });
    }
    return;
  }
  if (kind === "abc_event_exists") {
    const childId = await getChildId(ctx);
    const res = await ctx.request.get(`${ctx.baseUrl}/api/behavior-events?childId=${childId}`, { headers });
    expect(res.ok(), `behavior-events ${res.status()}`).toBeTruthy();
    const events = (await res.json()) as unknown[];
    expect(events.length).toBeGreaterThan(0);
    return;
  }
  if (kind === "parental_controls_ok") {
    const res = await ctx.request.get(`${ctx.baseUrl}/api/parental-controls`, { headers });
    expect(res.ok(), `parental-controls ${res.status()}`).toBeTruthy();
    const body = (await res.json()) as { pinIsSet?: boolean };
    expect(body.pinIsSet).toBe(true);
    return;
  }
  if (kind === "adaptive_state_ok") {
    const childId = await getChildId(ctx);
    const res = await ctx.request.get(`${ctx.baseUrl}/api/adaptive/state?childId=${childId}`, { headers });
    expect(res.ok(), `adaptive/state ${res.status()}`).toBeTruthy();
    return;
  }
  if (kind === "tablet_events_no_duplicate_client_ids") {
    const childId = await getChildId(ctx);
    const res = await ctx.request.get(
      `${ctx.baseUrl}/api/tablet/events?childId=${childId}&eventType=communication_tap&limit=50`,
      { headers },
    );
    expect(res.ok(), `tablet/events ${res.status()}`).toBeTruthy();
    const events = (await res.json()) as Array<{ clientEventId?: string }>;
    const ids = events.map((row) => row.clientEventId).filter((id): id is string => Boolean(id));
    expect(new Set(ids).size).toBe(ids.length);
    return;
  }
  if ((V1_BACKEND_CHECKS as readonly string[]).includes(kind)) return assertV1Backend(ctx, kind as V1BackendCheck);
  if ((FEEDBACK_BACKEND_CHECKS as readonly string[]).includes(kind)) return assertFeedbackBackend(ctx, kind as FeedbackBackendCheck);
  throw new Error(`Unknown backend assertion ${kind}`);
}

export const ACTIONS: Record<string, (ctx: ActionContext) => Promise<void>> = {
  login,
  complete_onboarding,
  assert_dashboard,
  set_parental_pin,
  enable_pin_lock,
  exit_child_mode,
  open_tablet,
  tap_core_intent,
  use_talk_support_words,
  use_talk_offline_then_sync,
  assert_v1_exclusions,
  double_tap_core_intent,
  add_and_remove_pronunciation_fix,
  assert_logs_row,
  open_settings,
  logout,
  open_configuration,
  save_config_theme,
  set_parental_pin_from_config,
  open_playtime_tab,
  open_assessment,
  submit_abc_entry,
  open_visit_packet,
  open_voice_analytics,
  open_adaptive,
  open_diagnose,
  open_team_section,
  assert_caregiver_therapist_route_redirects,
  submit_forgot_password,
  open_learn_and_play,
  tap_fast_support_break,
  enable_zero_minute_screen_time,
  assert_screen_time_locked_and_grant,
  assert_a11y_login_labels,
  assert_talk_tile_accessible_name,
  assert_unauthenticated_dashboard_redirect,
  assert_child_mode_locked,
  ...V1_ACTIONS,
  ...FEEDBACK_ACTIONS,
};
// Task (PR #311): synthetics block caregiver journeys while nothing is signed and use the engine's warning codes.
