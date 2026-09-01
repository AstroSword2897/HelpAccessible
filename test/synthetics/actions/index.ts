import { expect, type APIRequestContext, type Page } from "@playwright/test";
import type { SyntheticScenario } from "../../../shared/synthetics/scenario";
import type { Lease } from "../runner/lease";

export type ActionContext = {
  page: Page;
  request: APIRequestContext;
  baseUrl: string;
  lease: Lease;
  scenario: SyntheticScenario;
  runId: string;
};

async function fillAuthForm(page: Page, email: string, password: string, name?: string): Promise<void> {
  if (name != null) {
    await page.locator("#name").fill(name);
  }
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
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

export async function open_tablet(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/child");
  await expect(ctx.page.getByRole("button", { name: "Talk" })).toBeVisible({ timeout: 20_000 });
}

export async function tap_core_intent(ctx: ActionContext): Promise<void> {
  await open_tablet(ctx);
  const tile = ctx.page.getByRole("button", { name: "Yes" }).first();
  await expect(tile).toBeVisible({ timeout: 20_000 });
  await tile.click();
}

export async function assert_logs_row(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/dashboard/analytics");
  await expect(ctx.page.getByRole("heading", { name: "Activity Logs" })).toBeVisible({ timeout: 20_000 });
  // Avoid matching sr-only event type labels; assert caregiver-visible log copy.
  await expect(
    ctx.page.getByText(/Said something on Talk|Yes/i).first(),
  ).toBeVisible({ timeout: 20_000 });
}

export async function open_settings(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/dashboard/account");
  await expect(ctx.page.getByRole("heading", { name: /Account|Sign out/i }).or(ctx.page.getByText("Sign out of this device"))).toBeVisible({ timeout: 20_000 });
}

export async function logout(ctx: ActionContext): Promise<void> {
  await ctx.page.goto("/dashboard/account");
  await ctx.page.getByRole("button", { name: /Sign out/i }).click();
  await ctx.page.waitForURL(/\/(login)?$|\/$/);
}

export async function assertBackend(ctx: ActionContext, kind: string): Promise<void> {
  const cookieHeader = (await ctx.page.context().cookies(ctx.baseUrl))
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
  const headers = { Cookie: cookieHeader };
  if (kind === "auth_me") {
    const res = await ctx.request.get(`${ctx.baseUrl}/api/auth/me`, { headers });
    expect(res.ok(), `auth/me ${res.status()}`).toBeTruthy();
    return;
  }
  if (kind === "child_profile_exists") {
    const res = await ctx.request.get(`${ctx.baseUrl}/api/child-profile`, { headers });
    expect(res.ok(), `child-profile ${res.status()}`).toBeTruthy();
    const body = (await res.json()) as { id?: number };
    expect(body.id).toBeGreaterThan(0);
    return;
  }
  if (kind === "session_logs_nonempty") {
    const profile = await ctx.request.get(`${ctx.baseUrl}/api/child-profile`, { headers });
    const child = (await profile.json()) as { id?: number };
    const res = await ctx.request.get(`${ctx.baseUrl}/api/session-logs?childId=${child.id}&limit=20`, { headers });
    expect(res.ok(), `session-logs ${res.status()}`).toBeTruthy();
    const logs = (await res.json()) as unknown[];
    expect(logs.length).toBeGreaterThan(0);
    return;
  }
  if (kind === "behavior_recommendations_ok") {
    const profile = await ctx.request.get(`${ctx.baseUrl}/api/child-profile`, { headers });
    expect(profile.ok(), `child-profile ${profile.status()}`).toBeTruthy();
    const child = (await profile.json()) as { id?: number };
    expect(child.id).toBeGreaterThan(0);
    const res = await ctx.request.get(
      `${ctx.baseUrl}/api/behavior/recommendations?childId=${child.id}&windowDays=28&trace=1`,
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
    const allowed = new Set(["PROFILE_INCOMPLETE", "EVENTS_SKIPPED", "EVENTS_TRUNCATED"]);
    for (const code of body.engineTrace?.warnings ?? []) {
      expect(allowed.has(code), `unexpected warning code: ${code}`).toBeTruthy();
    }
    if (body.metricsDigest?.severityCounts) {
      expect(body.metricsDigest.severityCounts).toMatchObject({
        low: expect.any(Number),
        medium: expect.any(Number),
        high: expect.any(Number),
      });
    }
  }
}

export const ACTIONS: Record<string, (ctx: ActionContext) => Promise<void>> = {
  login,
  complete_onboarding,
  assert_dashboard,
  open_tablet,
  tap_core_intent,
  assert_logs_row,
  open_settings,
  logout,
};
