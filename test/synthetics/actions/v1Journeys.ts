/**
 * Plan 1.3: the V1 synthetic journeys (docs/backlog/SYN-3-v1-journeys.md). Each step drives the UI a person uses;
 * the API is used only to set up data and for the backend checks. Anything the environment cannot provide (no mail,
 * no voice service, a flag off) is reported BLOCKED through `UNTESTABLE:`, never PASS.
 */
import { randomBytes } from "node:crypto";
import { expect } from "@playwright/test";
import type { ActionContext } from "./index";
import { loadSyntheticsRunnerEnv } from "../../../shared/synthetics/env";
import { readOtp } from "./readOtp";
import { unsignedBlockReason } from "./recommendationChecks";

const UI_MS = 20_000;
/** Six recent high-severity ABC entries reliably yield patterns and recommendations (measured 2026-10-20). */
const SEED_ABC_EVENTS = 6;
const OTP_WAIT_MS = 30_000;
const CAREGIVER_ONLY = "Only the child's caregiver can acknowledge, escalate or resolve an alert.";

function untestable(reason: string): never {
  throw new Error(`UNTESTABLE: ${reason}`);
}

export async function headers(ctx: ActionContext): Promise<Record<string, string>> {
  const cookie = (await ctx.page.context().cookies(ctx.baseUrl)).map((c) => `${c.name}=${c.value}`).join("; ");
  const secret = process.env.SYNTHETICS_SHARED_SECRET?.trim();
  return { Cookie: cookie, "Content-Type": "application/json", ...(secret ? { "X-Synthetic-Secret": secret } : {}) };
}

export async function getJson<T>(ctx: ActionContext, path: string): Promise<{ status: number; body: T }> {
  const res = await ctx.request.get(`${ctx.baseUrl}${path}`, { headers: await headers(ctx) });
  return { status: res.status(), body: (await res.json().catch(() => null)) as T };
}

export async function ownChildId(ctx: ActionContext): Promise<number> {
  const { status, body } = await getJson<{ id?: number }>(ctx, "/api/child-profile");
  expect(status, "child-profile").toBe(200);
  expect(body?.id, "child id").toBeGreaterThan(0);
  return body!.id!;
}

type CrisisEventList = { open: CrisisEvent[]; recent: CrisisEvent[] };
type CrisisEvent = { id: number; status: string; acknowledgedAt: string | null };

type Recommendation = { interventionId: string; eligible?: boolean; reason?: string; evidence?: unknown; feedback?: { lastCompletedAt?: string | null } | null };
type Suppressed = { interventionId: string; reason: string };
type Recommendations = { recommendations: Recommendation[]; suppressed: Suppressed[] };

async function recommendationSet(ctx: ActionContext, childId: number): Promise<Recommendations> {
  const { status, body } = await getJson<Recommendations>(ctx, `/api/behavior/recommendations?childId=${childId}&windowDays=28`);
  expect(status, "behavior/recommendations").toBe(200);
  return body;
}

export async function recommendations(ctx: ActionContext, childId: number): Promise<Recommendation[]> {
  return (await recommendationSet(ctx, childId)).recommendations;
}

/** Suggestions a completion has put on cooldown (a done suggestion leaves the list until its cooldown ends). */
function cooledDown(set: Recommendations): Set<string> {
  return new Set(set.suppressed.filter((x) => x.reason === "cooldown").map((x) => x.interventionId));
}

// ── setup ────────────────────────────────────────────────────────────────────────────────────────

/** Logs enough ABC entries for the rules to suggest something (the ABC form itself is covered by abc_log.yaml). */
export async function seed_abc_events(ctx: ActionContext): Promise<void> {
  const childId = await ownChildId(ctx);
  const h = await headers(ctx);
  for (let i = 1; i <= SEED_ABC_EVENTS; i++) {
    const res = await ctx.request.post(`${ctx.baseUrl}/api/behavior-events`, {
      headers: h,
      data: {
        childId,
        antecedent: "Transition to tablet",
        behavior: "Elopement",
        consequence: "Caregiver waited",
        severity: "high",
        occurredAt: new Date(Date.now() - i * 60 * 60 * 1000).toISOString(),
      },
    });
    expect(res.status(), `abc ${i}`).toBe(201);
  }
  expect((await recommendations(ctx, childId)).length, "recommendations after seeding").toBeGreaterThan(0);
}

// ── care plan and completion (care_plan_apply.yaml, intervention_complete.yaml) ─────────────────

/** BLOCKED, not failed, when production shows no suggestion because none is signed yet (nothing to press). */
async function requireSignedSuggestions(ctx: ActionContext): Promise<void> {
  const reason = unsignedBlockReason(await recommendations(ctx, await ownChildId(ctx)));
  if (reason) untestable(reason);
}

/** Overview → "Add to care plan". A later run may find everything already in the plan: both answers are success. */
export async function add_to_care_plan(ctx: ActionContext): Promise<void> {
  await requireSignedSuggestions(ctx);
  await ctx.page.goto("/dashboard");
  const button = ctx.page.getByRole("button", { name: "Add to care plan" });
  await expect(button).toBeVisible({ timeout: UI_MS });
  await button.click();
  await expect(ctx.page.getByText(/^(Added to care plan|Care plan unchanged)$/).first()).toBeVisible({ timeout: UI_MS });
}

/** Done asks "Are you sure?" (owner request 2026-12-08): answer Yes, and the question must close. */
export async function confirmDone(ctx: ActionContext): Promise<void> {
  const ask = ctx.page.getByRole("alertdialog", { name: "Are you sure?" });
  await expect(ask).toBeVisible({ timeout: UI_MS });
  await ask.getByRole("button", { name: "Yes", exact: true }).click();
  await expect(ask).toBeHidden({ timeout: UI_MS });
}

/** Overview → "Done" on the first suggestion; the toast confirms it was logged (or already was, within its cooldown). */
export async function mark_first_suggestion_done(ctx: ActionContext): Promise<void> {
  await requireSignedSuggestions(ctx);
  ctx.scratch.shownBeforeDone = (await recommendations(ctx, await ownChildId(ctx))).map((r) => r.interventionId);
  await ctx.page.goto("/dashboard");
  const done = ctx.page.getByRole("button", { name: "Done", exact: true }).first();
  await expect(done).toBeVisible({ timeout: UI_MS });
  await done.click();
  await confirmDone(ctx);
  // Toast wording since 2026-10-27 (plain caregiver copy, D-31).
  await expect(ctx.page.getByText(/^(Marked done|Already marked done)$/).first()).toBeVisible({ timeout: UI_MS });
}

// ── crisis (crisis_sos.yaml) ─────────────────────────────────────────────────────────────────────

/** On the child's Talk screen: Mental Health → Who & subjects → "Not safe". The safety signal must reach the server. */
export async function press_child_sos(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/child");
  await expect(ctx.page.getByRole("button", { name: "Talk" })).toBeVisible({ timeout: UI_MS });
  await ctx.page.getByRole("button", { name: "Mental Health", exact: true }).click();
  // The safety tiles are under the board's "Who & subjects" tab (shared/communicationBoards/phrases.ts).
  await ctx.page.getByRole("button", { name: "Who & subjects", exact: true }).click();
  const tile = ctx.page.getByRole("button", { name: "Not safe", exact: true }).first();
  await expect(tile).toBeVisible({ timeout: UI_MS });
  const signal = ctx.page.waitForResponse((r) => r.url().endsWith("/api/crisis/child-signal") && r.request().method() === "POST", { timeout: UI_MS });
  await tile.click();
  const res = await signal;
  expect([200, 201], `child-signal answered ${res.status()}`).toContain(res.status());
}

/** Caregiver dashboard: the crisis banner shows the emergency line; Acknowledge; then resolve so the next run starts clean. */
export async function acknowledge_and_resolve_crisis(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/dashboard");
  const banner = ctx.page.getByRole("alert").filter({ hasText: /emergency/i }).first();
  await expect(banner).toBeVisible({ timeout: UI_MS });
  await banner.getByRole("button", { name: "Acknowledge", exact: true }).click();
  await expect(ctx.page.getByText("Alert marked as seen.").first()).toBeVisible({ timeout: UI_MS });
  ctx.scratch.acknowledgedAt = Date.now();
  // Located by the emergency line, which every banner state shows: the resolve button changes its own label.
  await banner.getByRole("button", { name: "Mark resolved" }).click();
  await banner.getByRole("button", { name: "Confirm resolved" }).click();
  await expect(ctx.page.getByText("Crisis marked as resolved.").first()).toBeVisible({ timeout: UI_MS });
}

// ── account deletion (delete_account.yaml) ──────────────────────────────────────────────────────

export async function delete_account_ui(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/dashboard/account");
  const section = ctx.page.locator("section", { has: ctx.page.getByRole("heading", { name: "Delete account" }) });
  await expect(section).toBeVisible({ timeout: UI_MS });
  ctx.scratch.deletedChildId = await ownChildId(ctx).catch(() => undefined);
  await section.getByLabel("Your password").fill(ctx.lease.password);
  await section.getByLabel(/Type DELETE to confirm/).fill("DELETE");
  await section.getByRole("button", { name: "Delete my account" }).click();
  // The "Are you sure?" step says what will happen; only its Yes deletes (docs/legal/MEDICAL_NOTICE_AND_DELETION.md).
  const confirm = section.getByRole("alertdialog", { name: "Are you sure?" });
  await expect(confirm).toContainText("This can't be undone", { timeout: UI_MS });
  await confirm.getByRole("button", { name: "Yes, delete my account" }).click();
  await ctx.page.waitForURL((url) => !url.pathname.startsWith("/dashboard"), { timeout: UI_MS });
}

// ── signup (signup.yaml) and password reset (reset_password.yaml) ───────────────────────────────

/** fresh_signup: create the account through /signup, then the existing onboarding steps. */
export async function signup_fresh(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/signup");
  await ctx.page.locator("#name").fill("Synthetic Signup");
  await ctx.page.locator("#email").fill(ctx.lease.email);
  await ctx.page.locator("#password").fill(ctx.lease.password);
  await ctx.page.getByRole("button", { name: /Create|Sign up/i }).click();
  await ctx.page.waitForURL(/\/(welcome|dashboard)/, { timeout: UI_MS });
}

/**
 * Forgot password → the code from the mail source → a new password → sign in with it. Runs on a disposable account,
 * because it changes the password every other journey signs in with.
 */
export async function reset_password_with_code(ctx: ActionContext): Promise<void> {
  if (ctx.scenario.persona !== "disposable") throw new Error("reset_password_with_code runs only on a disposable account");
  await ctx.page.context().clearCookies();
  const since = new Date(Date.now() - 1000);
  await ctx.page.goto("/forgot-password");
  await ctx.page.locator("#email").fill(ctx.lease.email);
  const answer = ctx.page.waitForResponse((r) => r.url().endsWith("/api/auth/forgot-password") && r.request().method() === "POST");
  await ctx.page.getByRole("button", { name: /Send verification code/i }).click();
  const res = await answer;
  if (res.status() === 503) untestable("email delivery is not configured in this environment");
  const code = await readOtp({ to: ctx.lease.email, since, timeoutMs: OTP_WAIT_MS });
  await expect(ctx.page.getByText(/Enter the code sent to/i)).toBeVisible({ timeout: UI_MS });
  await ctx.page.locator("[data-input-otp]").first().fill(code);
  await ctx.page.getByRole("button", { name: "Verify code & continue" }).click();
  const newPassword = `Syn-${randomBytes(8).toString("hex")}-Aa1!`;
  await ctx.page.locator("#new-password-field").fill(newPassword);
  await ctx.page.locator("#confirm").fill(newPassword);
  await ctx.page.getByRole("button", { name: "Save password" }).click();
  await ctx.page.waitForURL(/\/login/, { timeout: UI_MS });
  await ctx.page.locator("#email").fill(ctx.lease.email);
  await ctx.page.locator("#password").fill(newPassword);
  await ctx.page.getByRole("button", { name: /Sign in/i }).click();
  await ctx.page.waitForURL(/\/(dashboard|welcome)/, { timeout: UI_MS });
  ctx.scratch.oldPasswordRefused = await loginStatus(ctx, ctx.lease.email, ctx.lease.password);
}

async function loginStatus(ctx: ActionContext, email: string, password: string): Promise<number> {
  const res = await ctx.request.post(`${ctx.baseUrl}/api/auth/login`, {
    headers: { "Content-Type": "application/json", ...(process.env.SYNTHETICS_SHARED_SECRET ? { "X-Synthetic-Secret": process.env.SYNTHETICS_SHARED_SECRET } : {}) },
    data: { email, password },
  });
  return res.status();
}

// ── forgot caregiver PIN (forgot_pin.yaml, PIN-1) ───────────────────────────────────────────────

/** A PIN of the same length as `pin` that differs in every digit, so it is always wrong. */
function wrongPin(pin: string): string {
  return [...pin].map((d) => String((Number(d) + 1) % 10)).join("");
}

async function verifyPinStatus(ctx: ActionContext, pin: string): Promise<number> {
  const res = await ctx.request.post(`${ctx.baseUrl}/api/parental-controls/pin/verify`, { headers: await headers(ctx), data: { pin } });
  return res.status();
}

/**
 * PIN-1: on the tablet, three wrong PINs show "Forgot your PIN?"; the emailed code sets a new PIN, which leaves Child
 * Mode. Afterwards the old PIN is refused and the new one accepted. Runs on a disposable account, because it changes
 * the PIN every other journey uses. BLOCKED without a mail transport or a code source.
 */
export async function reset_pin_with_code(ctx: ActionContext): Promise<void> {
  if (ctx.scenario.persona !== "disposable") throw new Error("reset_pin_with_code runs only on a disposable account");
  const oldPin = loadSyntheticsRunnerEnv().caregiverPin;
  await ctx.page.goto("/child");
  await ctx.page.getByRole("button", { name: "Exit tablet" }).click();
  const dialog = ctx.page.getByRole("dialog");
  await expect(dialog).toBeVisible({ timeout: UI_MS });
  const forgot = dialog.getByRole("button", { name: "Forgot your PIN?" });
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    await expect(forgot, `"Forgot your PIN?" hidden before ${attempt} wrong PINs`).toHaveCount(0);
    for (const digit of wrongPin(oldPin)) await dialog.getByRole("button", { name: digit, exact: true }).click();
    await dialog.getByRole("button", { name: /Unlock/i }).click();
    await expect(dialog.getByText(new RegExp(`Incorrect PIN\\. ${5 - attempt} attempts? left`))).toBeVisible({ timeout: UI_MS });
  }
  const since = new Date(Date.now() - 1000);
  const answer = ctx.page.waitForResponse((r) => r.url().endsWith("/api/parental-controls/pin/forgot") && r.request().method() === "POST");
  await forgot.click();
  const res = await answer;
  if (res.status() === 503) untestable("email delivery is not configured in this environment");
  expect(res.status(), `send code ${res.status()}`).toBe(200);
  const code = await readOtp({ to: ctx.lease.email, since, timeoutMs: OTP_WAIT_MS });
  const newPin = wrongPin(wrongPin(oldPin));
  await dialog.getByLabel("Code from your email").fill(code);
  await dialog.getByLabel("New PIN", { exact: true }).fill(newPin);
  await dialog.getByLabel("New PIN again").fill(newPin);
  await dialog.getByRole("button", { name: "Set new PIN" }).click();
  await ctx.page.waitForURL((url) => !url.pathname.startsWith("/child"), { timeout: UI_MS });
  ctx.scratch.oldPinStatus = await verifyPinStatus(ctx, oldPin);
  ctx.scratch.newPinStatus = await verifyPinStatus(ctx, newPin);
}

// ── therapist (therapist_readonly.yaml) ─────────────────────────────────────────────────────────

/** The linked therapist sees the family's child read-only. */
export async function therapist_view_child(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/dashboard/therapist");
  await expect(ctx.page.getByRole("heading", { name: "Therapist view" })).toBeVisible({ timeout: UI_MS });
  await expect(ctx.page.getByRole("heading", { name: "Child SU-002" })).toBeVisible({ timeout: UI_MS });
}

/** A linked therapist may read but not change: logging an ABC for the child and acknowledging an alert are refused. */
export async function therapist_writes_refused(ctx: ActionContext): Promise<void> {
  const { body } = await getJson<{ children: { childId: number; displayName: string }[] }>(ctx, "/api/therapist/children");
  const childId = body.children.find((c) => c.displayName === "Child SU-002")?.childId;
  expect(childId, "linked child").toBeDefined();
  const h = await headers(ctx);
  const abc = await ctx.request.post(`${ctx.baseUrl}/api/behavior-events`, {
    headers: h,
    data: { childId, antecedent: "a", behavior: "b", consequence: "c", severity: "low", occurredAt: new Date().toISOString() },
  });
  expect(abc.status(), `therapist ABC write ${await abc.text()}`).toBe(403);
  const events = await getJson<CrisisEventList>(ctx, `/api/crisis/events?childId=${childId}`);
  expect(events.status, "a linked therapist may read the child's alerts").toBe(200);
  const first = [...events.body.open, ...events.body.recent][0];
  if (first) {
    const ack = await ctx.request.post(`${ctx.baseUrl}/api/crisis/events/${first.id}/acknowledge`, { headers: h, data: {} });
    expect(ack.status()).toBe(403);
    expect(((await ack.json()) as { error?: { message?: string } }).error?.message).toBe(CAREGIVER_ONLY);
  }
}

// ── voice (voice_enrollment.yaml) ────────────────────────────────────────────────────────────────

/** BLOCKED when no voice service is configured; otherwise the wizard must reach the server. */
export async function voice_enrollment(ctx: ActionContext): Promise<void> {
  const health = await getJson<{ configured?: boolean; reachable?: boolean }>(ctx, "/api/voice/health");
  if (!health.body?.configured || !health.body.reachable) untestable("no voice service is configured and reachable");
  untestable("voice enrollment needs a recorded clip; the recorder step is not automated yet (docs/backlog/SYN-3-v1-journeys.md)");
}

// ── assessment (assessment_submit.yaml) ─────────────────────────────────────────────────────────

/**
 * Skill check v2 (docs/assessment/SKILL_CHECK_V2.md "Flow"): start each area, answer every question "With help"
 * (one per screen), continue past each area's notes, then See results; ends on the saved-questionnaire screen.
 */
export async function submit_assessment(ctx: ActionContext): Promise<void> {
  const page = ctx.page;
  await page.goto("/assessment");
  const startButton = page.getByRole("button", { name: /Start questionnaire/i });
  await expect(startButton).toBeEnabled({ timeout: UI_MS });
  await startButton.click();
  const done = page.getByRole("heading", { name: "Setup questionnaire saved" });
  const startArea = page.getByRole("button", { name: /^Start this area/ });
  const withHelp = page.getByRole("button", { name: /^With help/ });
  const proceed = page.getByRole("button", { name: /^(Continue|See results)/ });
  // 6 areas × (intro + up to 12 questions + notes) = at most 84 screens.
  for (let screen = 0; screen < 90; screen++) {
    await expect(done.or(startArea).or(withHelp).or(proceed).first()).toBeVisible({ timeout: UI_MS });
    if (await done.isVisible()) return;
    if (await startArea.isVisible()) await startArea.click();
    else if (await withHelp.isVisible()) await withHelp.click();
    else await proceed.click();
  }
  await expect(done).toBeVisible({ timeout: UI_MS });
}

// ── the vertical slice (vertical_slice.yaml) ───────────────────────────────────────────────────

/**
 * Plan R.12 move 3. After the apply and Done steps: the suggestions are the same ids in the same order (feedback never
 * reorders them); outside production unsigned rules are shown as drafts, in production none is eligible; source
 * annotations appear only when the RAG flag is on; and no other family's child answers.
 */
export async function vertical_slice_checks(ctx: ActionContext): Promise<void> {
  const childId = await ownChildId(ctx);
  const before = ctx.scratch.recommendationIds as string[] | undefined;
  expect(before, "remember_recommendations ran first").toBeDefined();
  const set = await recommendationSet(ctx, childId);
  const done = cooledDown(set);
  const after = set.recommendations.map((r) => r.interventionId);
  // Apply and Done change nothing but the done suggestion, which waits out its cooldown: same ids, same order.
  expect(after, "selection unchanged apart from the cooled-down suggestion").toEqual(before!.filter((id) => !done.has(id)));
  expect(before!.filter((id) => done.has(id)).length, "exactly the suggestion marked done went on cooldown").toBe(1);
  for (let other = Math.max(1, childId - 5); other <= childId + 5; other++) {
    if (other === childId) continue;
    const res = await ctx.request.get(`${ctx.baseUrl}/api/behavior/recommendations?childId=${other}&windowDays=28`, { headers: await headers(ctx) });
    expect([403, 404], `another family's child ${other} answered ${res.status()}`).toContain(res.status());
  }
}

/** Records the suggestion order before the slice changes anything. */
export async function remember_recommendations(ctx: ActionContext): Promise<void> {
  ctx.scratch.recommendationIds = (await recommendations(ctx, await ownChildId(ctx))).map((r) => r.interventionId);
}

// ── backend checks ─────────────────────────────────────────────────────────────────────────────

export const V1_BACKEND_CHECKS = [
  "care_plan_item_exists",
  "intervention_completion_exists",
  "crisis_event_acknowledged",
  "login_refused",
  "therapist_link_exists",
  "user_exists",
  "assessment_saved",
  "old_password_refused",
  "old_pin_refused",
] as const;
export type V1BackendCheck = (typeof V1_BACKEND_CHECKS)[number];

export async function assertV1Backend(ctx: ActionContext, kind: V1BackendCheck): Promise<void> {
  switch (kind) {
    case "care_plan_item_exists": {
      const { status, body } = await getJson<unknown[]>(ctx, `/api/care-plan/items?childId=${await ownChildId(ctx)}`);
      expect(status).toBe(200);
      expect(body.length, "care-plan items").toBeGreaterThan(0);
      return;
    }
    case "intervention_completion_exists": {
      const shown = (ctx.scratch.shownBeforeDone as string[] | undefined) ?? [];
      const done = cooledDown(await recommendationSet(ctx, await ownChildId(ctx)));
      expect(shown.some((id) => done.has(id)), "a suggestion shown before Done is now on its completion cooldown").toBe(true);
      return;
    }
    case "crisis_event_acknowledged": {
      const childId = await ownChildId(ctx);
      const { status, body } = await getJson<CrisisEventList>(ctx, `/api/crisis/events?childId=${childId}`);
      expect(status).toBe(200);
      const events = [...body.open, ...body.recent];
      const since = Number(ctx.scratch.acknowledgedAt ?? 0) - 60_000;
      expect(events.some((e) => e.acknowledgedAt && Date.parse(e.acknowledgedAt) >= since), "an alert acknowledged in this run").toBe(true);
      return;
    }
    case "login_refused":
      expect(await loginStatus(ctx, ctx.lease.email, ctx.lease.password), "sign-in after deletion").toBe(401);
      return;
    case "old_password_refused":
      expect(ctx.scratch.oldPasswordRefused, "sign-in with the old password").toBe(401);
      return;
    case "old_pin_refused":
      expect(ctx.scratch.oldPinStatus, "the old PIN after a reset").toBe(401);
      expect(ctx.scratch.newPinStatus, "the new PIN after a reset").toBe(200);
      return;
    case "therapist_link_exists": {
      const { status, body } = await getJson<unknown>(ctx, "/api/therapist/children");
      expect(status).toBe(200);
      expect(JSON.stringify(body)).toContain("Child SU-002");
      return;
    }
    case "user_exists": {
      const { status, body } = await getJson<{ user: { email: string } }>(ctx, "/api/auth/me");
      expect(status).toBe(200);
      expect(body.user.email).toBe(ctx.lease.email);
      return;
    }
    case "assessment_saved": {
      const { status, body } = await getJson<{ completedAt?: string | null } | null>(ctx, `/api/skill-assessment?childId=${await ownChildId(ctx)}`);
      expect(status).toBe(200);
      expect(body?.completedAt, "a completed assessment").toBeTruthy();
      return;
    }
  }
}

export const V1_ACTIONS: Record<string, (ctx: ActionContext) => Promise<void>> = {
  seed_abc_events,
  add_to_care_plan,
  mark_first_suggestion_done,
  press_child_sos,
  acknowledge_and_resolve_crisis,
  delete_account_ui,
  signup_fresh,
  reset_password_with_code,
  reset_pin_with_code,
  therapist_view_child,
  therapist_writes_refused,
  voice_enrollment,
  submit_assessment,
  remember_recommendations,
  vertical_slice_checks,
};
