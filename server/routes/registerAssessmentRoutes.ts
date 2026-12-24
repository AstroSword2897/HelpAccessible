import type { Express } from "express";
import { clientErrorMessage } from "../security/clientErrorMessage";
import { logger } from "../log";
import { storage } from "../storage";
import { api } from "@shared/routes";
import { z } from "zod";
import { assertOwnsChild } from "../security/authMiddleware";
import { assertChildAccess } from "../security/childAccess";
import { isAssessmentAiAnalysisEnabled } from "../assessment/flags";
import { pseudonymise, type KnownNames } from "../assessment/pseudonymise";
import { parseAiReply } from "../assessment/aiReply";
import { reconcileAdaptiveBaseline } from "../adaptiveEngine";
import {
  requireAuth,
  resolveRequestedChildId,
} from "./httpContext";

export function registerAssessmentRoutes(app: Express): void {
  // —— Skill assessment (session-aware) ——
  app.get(api.skillAssessment.getLatest.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = api.skillAssessment.getLatest.query?.safeParse(req.query);
    if (parsed && !parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid query" });
    }
    const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
    const childProfile = await storage.getChildProfile(childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (
      !(await assertChildAccess(req, res, storage, childProfile.userId, childId, "read"))
    ) {
      return;
    }
    const latest = await storage.getLatestSkillAssessment(childId);
    // Invariant A: skill-assessment GET must not leak shadow fields.
    const { assertNoShadowLeakage } = await import("@shared/assessment/invariants");
    assertNoShadowLeakage(latest);
    res.json(latest ?? null);
  });

  app.post(api.skillAssessment.submit.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const input = api.skillAssessment.submit.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, input.childId);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
      const { itemResponses, domainScores: clientDomainScores, ...rest } = input;
      const { authoritativeScoresFromSubmit, NotEnoughAnswersError } = await import(
        "@shared/assessment/deterministicScoring"
      );
      const { ageInMonths } = await import("@shared/assessment/age");
      // Skill check v2: the age is worked out here from the profile, never taken from the client.
      const ageMonths = ageInMonths(childProfile.dateOfBirth, new Date());
      let authoritative;
      try {
        authoritative = authoritativeScoresFromSubmit({
          domainScores: clientDomainScores as import("@shared/schema").AssessmentDomainScores,
          itemResponses,
          ageMonths,
        });
      } catch (e) {
        if (e instanceof NotEnoughAnswersError) return res.status(400).json({ message: e.message });
        throw e;
      }
      const assessment = await storage.createSkillAssessment({
        ...rest,
        childId,
        ageMonths,
        domainScores: authoritative.domainScores,
        supportLevel: authoritative.supportLevel,
        recommendedComplexity: authoritative.recommendedComplexity,
        itemResponses,
      });

      try {
        const { buildAssessmentCompletedOutbox } = await import("../events/outboxEnvelopes");
        const { acknowledgeAssessmentCompleted } = await import(
          "../assessment/assessmentCompletedConsumer"
        );
        const { insert, envelope } = buildAssessmentCompletedOutbox({
          id: assessment.id,
          childId: assessment.childId,
          supportLevel: assessment.supportLevel as 1 | 2 | 3,
          domainScores: assessment.domainScores as import("@shared/schema").AssessmentDomainScores,
          completedAt: assessment.completedAt ?? new Date(),
        });
        await storage.insertOutboxEvent(insert);
        acknowledgeAssessmentCompleted(envelope);
      } catch (e) {
        logger.error({ err: e }, "[skill-assessment] assessment.completed.v1 outbox failed (non-fatal)");
      }

      try {
        await reconcileAdaptiveBaseline(storage, childId, "caregiver");
      } catch (e) {
        logger.error({ err: e }, "[skill-assessment] adaptive reconcile failed (non-fatal)");
      }

      // Invariant A: never return theta / shadow_* / cutpoint_version on this route.
      const { isAssessmentRaschShadowEnabled, isAssessmentCatShadowEnabled } = await import(
        "../assessment/flags"
      );
      if (isAssessmentRaschShadowEnabled() && itemResponses?.length) {
        void (async () => {
          try {
            const { runShadowScoringAfterCommit } = await import("../assessment/shadowScoring");
            const bank = await storage.listItemBank();
            const responses = itemResponses.map((ir) => {
              const row = bank.find((b) => b.itemCode === ir.itemCode && b.retiredAt == null);
              const steps = (row?.stepThresholds ?? ["-0.5", "0.5"]).map(Number);
              return {
                itemCode: ir.itemCode,
                response: ir.response,
                difficultyB: Number(row?.difficultyB ?? 0),
                stepThresholds: [steps[0] ?? -0.5, steps[1] ?? 0.5] as [number, number],
                provisional: row?.status === "provisional",
              };
            });
            const result = await runShadowScoringAfterCommit({
              skillAssessmentId: assessment.id,
              deterministicSupportLevel: assessment.supportLevel,
              responses,
            });
            if (result.ok) {
              await storage.insertShadowScore({
                skillAssessmentId: result.payload.skillAssessmentId,
                model: result.payload.model,
                estimatorVersion: result.payload.estimatorVersion,
                cutpointVersion: result.payload.cutpointVersion,
                theta: result.payload.theta != null ? String(result.payload.theta) : null,
                standardError:
                  result.payload.standardError != null
                    ? String(result.payload.standardError)
                    : null,
                itemsUsed: result.payload.itemsUsed,
                provisionalItemsUsed: result.payload.provisionalItemsUsed,
                estimatorStatus: result.payload.estimatorStatus,
                shadowSupportLevel: result.payload.shadowSupportLevel,
                deterministicSupportLevel: result.payload.deterministicSupportLevel,
                deterministicRecomputedSupportLevel:
                  result.payload.deterministicRecomputedSupportLevel,
              });
            }
            if (isAssessmentCatShadowEnabled()) {
              const { replayCatOnFixedForm } = await import(
                "@shared/assessment/psychometrics/cat/replayCatOnFixedForm"
              );
              const catBank = responses.map((r) => ({
                itemCode: r.itemCode,
                domain: r.itemCode.split(".")[0] ?? "unknown",
                difficultyB: r.difficultyB,
                stepThresholds: r.stepThresholds,
                provisional: r.provisional === true,
              }));
              const recorded = Object.fromEntries(
                itemResponses.map((ir) => [ir.itemCode, ir.response]),
              );
              const catReplay = replayCatOnFixedForm(catBank, recorded);
              const catResult = await runShadowScoringAfterCommit({
                skillAssessmentId: assessment.id,
                deterministicSupportLevel: assessment.supportLevel,
                model: "rasch_pcm_cat",
                responses: catReplay.administeredCodes.map((code) => {
                  const base = responses.find((r) => r.itemCode === code)!;
                  return {
                    ...base,
                    response: recorded[code]!,
                  };
                }),
              });
              if (catResult.ok) {
                await storage.insertShadowScore({
                  skillAssessmentId: catResult.payload.skillAssessmentId,
                  model: catResult.payload.model,
                  estimatorVersion: catResult.payload.estimatorVersion,
                  cutpointVersion: catResult.payload.cutpointVersion,
                  theta:
                    catResult.payload.theta != null ? String(catResult.payload.theta) : null,
                  standardError:
                    catResult.payload.standardError != null
                      ? String(catResult.payload.standardError)
                      : null,
                  itemsUsed: catResult.payload.itemsUsed,
                  provisionalItemsUsed: catResult.payload.provisionalItemsUsed,
                  estimatorStatus: `${catResult.payload.estimatorStatus}:${catReplay.status}`,
                  shadowSupportLevel: catResult.payload.shadowSupportLevel,
                  deterministicSupportLevel: catResult.payload.deterministicSupportLevel,
                  deterministicRecomputedSupportLevel:
                    catResult.payload.deterministicRecomputedSupportLevel,
                });
              }
            }
          } catch (e) {
            logger.error({ err: e }, "[skill-assessment] shadow scoring failed (non-fatal)");
          }
        })();
      }

      const { assertNoShadowLeakage } = await import("@shared/assessment/invariants");
      assertNoShadowLeakage(assessment);
      res.status(201).json(assessment);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.issues[0].message, field: err.issues[0].path.join(".") });
      }
      logger.error({ err }, "[skill-assessment]");
      // SEC-09: never return internal error text on a 5xx.
      res.status(500).json({ message: clientErrorMessage(500, err instanceof Error ? err : undefined) });
    }
  });

  // —— Assessment analyze ——
  app.post(api.assessmentAnalyze.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const { childId: requestedChildId, scaleAnswers, freeResponses } = api.assessmentAnalyze.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, requestedChildId);

      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (
        !(await assertChildAccess(req, res, storage, childProfile.userId, childId, "write"))
      ) {
        return;
      }

      // Caregiver free text often names the child and their health; it leaves the server only when
      // ASSESSMENT_AI_ANALYSIS is explicitly on, never merely because a key exists (VERIFY-4).
      const apiKey = isAssessmentAiAnalysisEnabled() ? process.env.OPENAI_API_KEY?.trim() : undefined;
      let summary: string;
      let suggestedDomainScores: Record<string, number> | undefined;
      let suggestedSupportLevel: number | undefined;

      if (apiKey) {
        // A-17 (v1_intel §7.6): only the scale answers and pseudonymised free text leave the server; no ids.
        const known: KnownNames = { child: childProfile.name, caregiver: req.sessionUser.name ?? "" };
        const outboundScale = pseudonymiseKeys(scaleAnswers, known);
        const outboundFree = Object.fromEntries(
          Object.entries(freeResponses ?? {}).map(([k, v]) => [pseudonymise(k, known), pseudonymise(v, known)]),
        );
        const prompt = `You are an autism support assessor. Based on the following caregiver assessment data, provide a brief, professional summary of support needs (communication, social, adaptive, play, physical, advanced) and recommend a support tier. Do not diagnose. Use plain language for caregivers.

  Scale answers (1=limited, 2=emerging, 3=consistent): ${JSON.stringify(outboundScale)}

  Free-text responses: ${JSON.stringify(outboundFree)}

  Respond with a JSON object only: { "summary": "2-4 sentences", "suggestedDomainScores": { "communication": 1-3, "social": 1-3, "adaptive": 1-3, "play": 1-3, "physical": 1-3, "advanced": 1-3 }, "suggestedSupportLevel": 1 or 2 or 3 }`;

        const openaiRes = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ model: "gpt-4o-mini", messages: [{ role: "user", content: prompt }], temperature: 0.3 }),
        });
        if (!openaiRes.ok) {
          const errText = await openaiRes.text();
          // SEC-09: the upstream body stays in the server log; the client gets a fixed message.
          logger.warn(
            { event_type: "assessment_llm_failed", status: openaiRes.status, body: errText.slice(0, 200) },
            "[assessment/analyze] upstream model request failed",
          );
          return res.status(502).json({ message: "AI analysis is unavailable right now." });
        }
        const data = (await openaiRes.json()) as { choices?: Array<{ message?: { content?: string } }> };
        // A-17: the reply is checked before anyone sees it; anything unexpected gets the fixed message.
        const checked = parseAiReply(data.choices?.[0]?.message?.content ?? "");
        if (!checked) {
          logger.warn({ event_type: "assessment_llm_reply_refused" }, "[assessment/analyze] model reply failed its checks");
          return res.status(502).json({ message: "AI analysis is unavailable right now." });
        }
        summary = checked.summary;
        suggestedDomainScores = checked.suggestedDomainScores;
        suggestedSupportLevel = checked.suggestedSupportLevel;
      } else {
        const { computeSupportLevelFromScaleAnswers } = await import(
          "@shared/assessment/deterministicScoring"
        );
        const tier = computeSupportLevelFromScaleAnswers(scaleAnswers);
        const avg =
          Object.values(scaleAnswers).filter((v) => typeof v === "number").reduce((a, b) => a + b, 0) /
            Math.max(1, Object.values(scaleAnswers).filter((v) => typeof v === "number").length) || 2;
        const freeText = Object.entries(freeResponses ?? {})
          .filter(([, v]) => v?.trim())
          .map(([k, v]) => `${k}: ${(v as string).slice(0, 80)}...`)
          .join("; ");
        summary = `Based on the scale answers (average ${avg.toFixed(1)}), support needs align with tier ${tier}. ${freeText ? `Caregiver notes: ${freeText}` : "No free-text notes provided."}`;
        suggestedSupportLevel = tier;
      }

      const updated = await storage.updateLatestSkillAssessmentAiSummary(childId, summary);
      if (!updated) {
        logger.warn(
          { childId },
          "[assessment/analyze] No latest skill assessment row found to persist aiSummary",
        );
      }

      res.json(api.assessmentAnalyze.responses[200].parse({ summary, suggestedDomainScores, suggestedSupportLevel }));
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.issues[0].message, field: err.issues[0].path.join(".") });
      }
      logger.error({ err }, "[assessment/analyze]");
      // SEC-09: never return internal error text on a 5xx.
      res.status(500).json({ message: clientErrorMessage(500, err instanceof Error ? err : undefined) });
    }
  });

  // Public catalog surface only — never expose IRT params (F-ASSESS-002).
  app.get("/api/assessment/item-bank", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const domain = typeof req.query.domain === "string" ? req.query.domain : undefined;
    const rows = await storage.listItemBank(domain);
    res.json(
      rows.map((r) => ({
        itemCode: r.itemCode,
        domain: r.domain,
        itemText: r.itemText,
        status: r.status,
      })),
    );
  });
}

/** A-17: question keys come from the client, so they are pseudonymised like the answers. */
function pseudonymiseKeys(answers: Record<string, number>, known: KnownNames): Record<string, number> {
  return Object.fromEntries(Object.entries(answers).map(([k, v]) => [pseudonymise(k, known), v]));
}
