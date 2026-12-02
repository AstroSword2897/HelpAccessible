import type { Request, Response } from "express";
import { z } from "zod";
import {
  authoritativeScoresFromSubmit,
  computeSupportLevelFromScaleAnswers,
  IncompleteAssessmentError,
} from "@shared/assessment/deterministicScoring";
import { assertNoShadowLeakage } from "@shared/assessment/invariants";
import type { AssessmentStore } from "../store";

const submitBodySchema = z.object({
  childId: z.number().int().positive(),
  domainScores: z.record(z.number()),
  supportLevel: z.number().int().min(1).max(3).optional(),
  recommendedComplexity: z.number().int().min(1).max(3).optional(),
  itemResponses: z
    .array(
      z.object({
        itemCode: z.string(),
        response: z.number(),
      }),
    )
    .optional(),
});

export function getLatestHandler(store: AssessmentStore) {
  return (req: Request, res: Response): void => {
    const childId = Number(req.query.childId);
    if (!Number.isFinite(childId) || childId <= 0) {
      res.status(400).json({ message: "childId required" });
      return;
    }
    const latest = store.getLatest(childId);
    assertNoShadowLeakage(latest);
    res.status(200).json(latest);
  };
}

export function submitHandler(store: AssessmentStore) {
  return (req: Request, res: Response): void => {
    const parsed = submitBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid body" });
      return;
    }
    const { childId, domainScores, itemResponses } = parsed.data;
    let authoritative: ReturnType<typeof authoritativeScoresFromSubmit>;
    try {
      authoritative = authoritativeScoresFromSubmit({
        domainScores: domainScores as import("@shared/assessmentSchema").AssessmentDomainScores,
        itemResponses,
      });
    } catch (e) {
      // Same rule as the monolith: no valid item response, nothing to score (client scores are not authoritative).
      if (e instanceof IncompleteAssessmentError) {
        res.status(400).json({ code: e.code, message: e.message });
        return;
      }
      throw e;
    }
    const row = store.create({
      childId,
      domainScores: authoritative.domainScores,
      supportLevel: authoritative.supportLevel,
      recommendedComplexity: authoritative.recommendedComplexity,
      aiSummary: null,
      itemResponses,
    });
    assertNoShadowLeakage(row);
    res.status(201).json(row);
  };
}

export function analyzeHandler(store: AssessmentStore) {
  return (req: Request, res: Response): void => {
    const body = z
      .object({
        childId: z.number().int().positive(),
        scaleAnswers: z.record(z.number()),
        freeResponses: z.record(z.string()).optional(),
      })
      .safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ message: body.error.errors[0]?.message ?? "Invalid body" });
      return;
    }
    // S3 / ADR 009: OpenAI keys stay on monolith. Service returns deterministic summary only.
    const tier = computeSupportLevelFromScaleAnswers(body.data.scaleAnswers);
    const summary = `Deterministic assessment-service summary (tier ${tier}). LLM analyze remains on monolith when OPENAI_API_KEY is configured there.`;
    store.updateAiSummary(body.data.childId, summary);
    res.status(200).json({
      summary,
      suggestedSupportLevel: tier,
    });
  };
}

export function itemBankHandler(store: AssessmentStore) {
  return (req: Request, res: Response): void => {
    const domain = typeof req.query.domain === "string" ? req.query.domain : undefined;
    const rows = store.listItemBank(domain).map((r) => ({
      itemCode: r.itemCode,
      domain: r.domain,
      itemText: r.itemText,
      status: r.status,
    }));
    for (const row of rows) {
      assertNoShadowLeakage(row);
      if ("difficultyB" in row || "discriminationA" in row) {
        res.status(500).json({ message: "IRT leak" });
        return;
      }
    }
    res.status(200).json(rows);
  };
}
