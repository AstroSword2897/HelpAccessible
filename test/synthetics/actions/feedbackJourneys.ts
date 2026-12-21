/**
 * Feedback consolidation package 6 (docs/FUNCTIONAL_CONFORMANCE.md §2): synthetic journeys for the caregiver feedback
 * lifecycle on the real UI. A caregiver reports on a plan item, sees it move to "Needs review", marks it done against
 * the plan item, and asks their therapist; a linked therapist sends a review that leaves the family's plan alone.
 * The API is used only for the backend checks.
 */
import { expect } from "@playwright/test";
import type { ActionContext } from "./index";
import { confirmDone, getJson, ownChildId, recommendations } from "./v1Journeys";

const UI_MS = 20_000;
const LINKED_CHILD = "Child SU-002";

type Report = { interventionId: string; carePlanItemId: number | null; report: string; reportedAt: string };
type Review = { id: number; status: string; finding: string | null; carePlanItemId: number | null; createdAt: string; reviewedAt: string | null };
type PlanItem = { id: number; interventionId: string | null; goalText: string; status: string | null };

const startedAt = (ctx: ActionContext) => Number((ctx.scratch.feedbackStartedAt ??= Date.now() - 1_000));

/** The "This week" section on Overview. */
async function thisWeek(ctx: ActionContext) {
  await ctx.page.goto("/dashboard");
  const section = ctx.page.getByRole("region", { name: "This week" });
  await expect(section).toBeVisible({ timeout: UI_MS });
  return section;
}

/** "How did it go?" on the first plan item: records the report and waits for the confirmation toast. */
async function reportOnFirstPlanItem(ctx: ActionContext, label: string): Promise<void> {
  startedAt(ctx);
  ctx.scratch.idsBeforeReport = (await recommendations(ctx, await ownChildId(ctx))).map((r) => r.interventionId);
  const section = await thisWeek(ctx);
  const group = section.getByRole("group", { name: /^How did it go with / }).first();
  await expect(group).toBeVisible({ timeout: UI_MS });
  const saved = ctx.page.waitForResponse((r) => r.url().endsWith("/api/behavior/outcome-reports") && r.request().method() === "POST", { timeout: UI_MS });
  await group.getByRole("button", { name: label, exact: true }).click();
  expect((await saved).status(), "outcome report saved").toBe(201);
  await expect(ctx.page.getByText("Thanks, noted").first()).toBeVisible({ timeout: UI_MS });
}

export async function report_not_a_fit(ctx: ActionContext): Promise<void> {
  await reportOnFirstPlanItem(ctx, "Not a fit");
}

export async function report_needs_support(ctx: ActionContext): Promise<void> {
  await reportOnFirstPlanItem(ctx, "Needs support");
}

/** A report is not a Done: the suggestions are exactly what they were before it (ADR-019 §4). */
export async function assert_recommendations_unchanged(ctx: ActionContext): Promise<void> {
  const before = ctx.scratch.idsBeforeReport as string[] | undefined;
  expect(before, "suggestions recorded before the report").toBeDefined();
  expect((await recommendations(ctx, await ownChildId(ctx))).map((r) => r.interventionId)).toEqual(before);
}

/** The reported item now sits under "Needs review", and says what the caregiver said. */
export async function assert_item_needs_review(ctx: ActionContext): Promise<void> {
  const section = await thisWeek(ctx);
  await expect(section.getByText(/^You said: Not a fit/).first()).toBeVisible({ timeout: UI_MS });
}

/** Done on the reviewed plan item (not on a suggestion): the completion is recorded against that item. */
export async function mark_reviewed_item_done(ctx: ActionContext): Promise<void> {
  const section = await thisWeek(ctx);
  const item = section.getByRole("listitem").filter({ hasText: /You said: Not a fit/ }).first();
  await expect(item).toBeVisible({ timeout: UI_MS });
  ctx.scratch.reviewedItemTitle = await item.getAttribute("aria-label");
  await item.getByRole("button", { name: "Done", exact: true }).click();
  await confirmDone(ctx);
  await expect(ctx.page.getByText(/^(Marked done|Already marked done)$/).first()).toBeVisible({ timeout: UI_MS });
}

/** "Ask your therapist" on an item in "Needs review"; it then says it is waiting. */
export async function ask_therapist(ctx: ActionContext): Promise<void> {
  const section = await thisWeek(ctx);
  const ask = section.getByRole("button", { name: "Ask your therapist" }).first();
  await expect(ask).toBeVisible({ timeout: UI_MS });
  await ask.click();
  await expect(ctx.page.getByText("Sent to your therapist").first()).toBeVisible({ timeout: UI_MS });
  await expect(section.getByText("Waiting for your therapist.").first()).toBeVisible({ timeout: UI_MS });
}

async function linkedChildId(ctx: ActionContext): Promise<number> {
  const { body } = await getJson<{ children: { childId: number; displayName: string }[] }>(ctx, "/api/therapist/children");
  const childId = body.children.find((c) => c.displayName === LINKED_CHILD)?.childId;
  expect(childId, "linked child").toBeDefined();
  return childId!;
}

/** Therapist dashboard → "Send a review" with No concern and a note; it appears in the past reviews. */
export async function therapist_send_review(ctx: ActionContext): Promise<void> {
  startedAt(ctx);
  const childId = await linkedChildId(ctx);
  const summary = await getJson<{ carePlanItems: PlanItem[] }>(ctx, `/api/therapist/children/${childId}/summary`);
  ctx.scratch.planBeforeReview = summary.body.carePlanItems;
  await ctx.page.goto("/dashboard/therapist");
  const form = ctx.page.getByRole("form", { name: "Send a review" });
  await expect(form).toBeVisible({ timeout: UI_MS });
  await form.getByLabel("No concern").check();
  await form.getByLabel(/Note for the caregiver/).fill("Synthetic check: no change needed.");
  const sent = ctx.page.waitForResponse((r) => r.url().endsWith(`/api/therapist/children/${childId}/reviews`) && r.request().method() === "POST", { timeout: UI_MS });
  await form.getByRole("button", { name: "Send review" }).click();
  expect((await sent).status(), "review sent").toBe(201);
  await expect(ctx.page.getByRole("listitem", { name: /^Therapist review: / }).first()).toBeVisible({ timeout: UI_MS });
}

export const FEEDBACK_ACTIONS = {
  report_not_a_fit,
  report_needs_support,
  assert_recommendations_unchanged,
  assert_item_needs_review,
  mark_reviewed_item_done,
  ask_therapist,
  therapist_send_review,
};

// ── backend checks ─────────────────────────────────────────────────────────────────────────────

export const FEEDBACK_BACKEND_CHECKS = [
  "outcome_report_recorded",
  "completion_linked_to_plan_item",
  "review_request_open",
  "therapist_review_recorded",
] as const;
export type FeedbackBackendCheck = (typeof FEEDBACK_BACKEND_CHECKS)[number];

export async function assertFeedbackBackend(ctx: ActionContext, kind: FeedbackBackendCheck): Promise<void> {
  const since = startedAt(ctx);
  switch (kind) {
    case "outcome_report_recorded": {
      const { status, body } = await getJson<{ latest: Report[] }>(ctx, `/api/behavior/outcome-reports?childId=${await ownChildId(ctx)}`);
      expect(status).toBe(200);
      expect(body.latest.some((r) => Date.parse(r.reportedAt) >= since && r.carePlanItemId !== null), "a report on a plan item from this run").toBe(true);
      return;
    }
    case "completion_linked_to_plan_item": {
      const childId = await ownChildId(ctx);
      const exported = await getJson<{ carePlanItems: PlanItem[]; interventionCompletions: Array<{ interventionId: string; carePlanItemId: number | null; createdAt: string }> }>(
        ctx,
        `/api/behavior/export?childId=${childId}`,
      );
      expect(exported.status).toBe(200);
      const items = new Map(exported.body.carePlanItems.map((i) => [i.id, i]));
      const linked = exported.body.interventionCompletions.filter((c) => c.carePlanItemId !== null && Date.parse(c.createdAt) >= since);
      expect(linked.length, "a completion from this run names its plan item").toBeGreaterThan(0);
      for (const c of linked) expect(items.get(c.carePlanItemId!)?.interventionId, "the plan item is for the same idea").toBe(c.interventionId);
      return;
    }
    case "review_request_open": {
      const { status, body } = await getJson<{ reviews: Review[] }>(ctx, `/api/behavior/reviews?childId=${await ownChildId(ctx)}`);
      expect(status).toBe(200);
      expect(body.reviews.some((r) => r.status === "requested" && r.carePlanItemId !== null && Date.parse(r.createdAt) >= since), "an open request from this run").toBe(true);
      return;
    }
    case "therapist_review_recorded": {
      const childId = await linkedChildId(ctx);
      const { status, body } = await getJson<{ reviews: Review[] }>(ctx, `/api/therapist/children/${childId}/reviews`);
      expect(status).toBe(200);
      expect(body.reviews.some((r) => r.status === "reviewed" && r.finding === "no_concern" && Date.parse(r.reviewedAt ?? "") >= since), "a review sent in this run").toBe(true);
      const after = await getJson<{ carePlanItems: PlanItem[] }>(ctx, `/api/therapist/children/${childId}/summary`);
      expect(after.body.carePlanItems, "the family's plan is unchanged by the review").toEqual(ctx.scratch.planBeforeReview);
      return;
    }
  }
}
