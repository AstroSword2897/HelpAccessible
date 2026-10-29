/**
 * Plan 2.2: GET /api/behavior/rule-effectiveness, operator only (docs/behavior/RULE_EFFECTIVENESS.md § Access).
 *
 * Authorised by the operator token (x-auxel-operator-token = OPERATOR_API_TOKEN), never by a family session.
 * Without a configured token, or with a wrong one, it answers 404, as if absent. It takes no parameters: closed
 * weeks and the current trailing windows only, with small cells withheld, so no answer can be differenced against
 * another to single out a family.
 */
import { timingSafeEqual } from "node:crypto";
import type { Express, Request, Response } from "express";
import { latestClosedWeek, releaseWeek, releaseWindow, RuleEffectiveness, windowRemainder } from "@shared/behavior/ruleEffectiveness";
import { storage as defaultStorage } from "../storage";
import type { IStorage } from "../storage/types";
import { currentWindows, inputsSince } from "../behavior/ruleEffectivenessJob";

export const OPERATOR_TOKEN_HEADER = "x-auxel-operator-token";

export function isOperatorRequest(req: Request, env: NodeJS.ProcessEnv = process.env): boolean {
  const expected = env.OPERATOR_API_TOKEN?.trim();
  const provided = req.get(OPERATOR_TOKEN_HEADER)?.trim();
  if (!expected || !provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function registerRuleEffectivenessRoutes(app: Express, storage: IStorage = defaultStorage): void {
  app.get("/api/behavior/rule-effectiveness", async (req: Request, res: Response) => {
    if (!isOperatorRequest(req)) {
      return res.status(404).json({ error: { code: "NOT_FOUND", message: "API route not found" } });
    }
    const now = new Date();
    const [weeks, flags, children] = await Promise.all([
      storage.listRuleEffectivenessWeeks(),
      storage.listRuleEffectivenessFlags(),
      storage.listRuleEffectivenessInputs(inputsSince(now)),
    ]);
    const releasedWeeks = weeks.map(releaseWeek);
    // D-20: per rule key, the weeks whose counts are released; a window is withheld when subtracting them would
    // reveal a small cell. An ineligible window releases nothing but the fact that it is too small.
    const releasedByKey = new Map<string, Set<string>>();
    for (const week of releasedWeeks) {
      if (week.suppressed) continue;
      const key = `${week.rulesetVersion}|${week.ruleId}`;
      releasedByKey.set(key, (releasedByKey.get(key) ?? new Set<string>()).add(week.appliedWeek));
    }
    const windows = currentWindows(children, now).map((w) =>
      releaseWindow(
        w,
        windowRemainder(children, w.rulesetVersion, w.ruleId, w.windowEnd, releasedByKey.get(`${w.rulesetVersion}|${w.ruleId}`) ?? new Set(), now),
      ),
    );
    res.json({
      schemaVersion: "1.0.0",
      generatedAt: now.toISOString(),
      latestClosedWeek: latestClosedWeek(now),
      wording: "Outcomes are associated with a rule; they do not show that the rule produced them.",
      denominators: {
        applyRate: "recommended (children shown the rule at an apply, once per week)",
        practisingRate: "applied",
        stallRate: "pastReview (applied items whose review date has passed)",
        improvingRate: "mature (applied items 28+ days old)",
        adverseRate: "mature",
      },
      smallCells: {
        minAppliedPerWeek: RuleEffectiveness.minAppliedPerWeek,
        minHouseholdsPerWeek: RuleEffectiveness.minHouseholdsPerWeek,
        minMaturePerWindow: RuleEffectiveness.minMaturePerWindow,
        minHouseholdsPerWindow: RuleEffectiveness.minHouseholdsPerWindow,
      },
      weeks: releasedWeeks,
      windows,
      flags: flags.map((f) => ({
        rulesetVersion: f.rulesetVersion,
        ruleId: f.ruleId,
        trigger: f.trigger,
        windowEnd: String(f.windowEnd),
        status: f.status,
        decision: f.decision,
        metrics: f.metricsJson,
      })),
    });
  });
}
