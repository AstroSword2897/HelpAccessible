import type { Request, Response } from "express";
import { z } from "zod";
import {
  authoritativeScoresFromSubmit,
  computeSupportLevelFromScaleAnswers,
} from "@shared/assessment/deterministicScoring";
import { assertNoShadowLeakage } from "@shared/assessment/invariants";
import { answeredAssessmentItemResponsesSchema } from "@shared/assessment/itemResponses";
import type { AssessmentStore } from "../store";

const submitBodySchema = z.object({
  childId: z.number().int().positive(),
  domainScores: z.record(z.string(), z.number()),
  supportLevel: z.number().int().min(1).max(3).optional(),
  recommendedComplexity: z.number().int().min(1).max(3).optional(),
  itemResponses: answeredAssessmentItemResponsesSchema,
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
      res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid body" });
      return;
    }
    const { childId, domainScores, itemResponses } = parsed.data;
    const authoritative = authoritativeScoresFromSubmit({
      domainScores: domainScores as import("@shared/assessmentSchema").AssessmentDomainScores,
      itemResponses,
    });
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
        scaleAnswers: z.record(z.string(), z.number()),
        freeResponses: z.record(z.string(), z.string()).optional(),
      })
      .safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ message: body.error.issues[0]?.message ?? "Invalid body" });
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
