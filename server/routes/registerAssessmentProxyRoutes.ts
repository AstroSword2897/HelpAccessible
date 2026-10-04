import type { Express, Request, Response } from "express";
import { storage } from "../storage";
import { assertOwnsChild } from "../security/authMiddleware";
import { assertChildAccess } from "../security/childAccess";
import { getAssessmentServiceToken, getAssessmentServiceUrl, isAssessmentViaService } from "../assessmentServiceClient";
import { requireAuth, resolveRequestedChildId } from "./httpContext";
import { logger } from "../log";
import { api } from "@shared/routes";

async function forwardToAssessmentService(
  req: Request,
  res: Response,
  upstreamPath: string,
): Promise<void> {
  const base = getAssessmentServiceUrl();
  if (!base || !isAssessmentViaService()) {
    res.status(404).json({ message: "assessment-service not enabled" });
    return;
  }
  const qs = req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : "";
  const url = `${base}${upstreamPath}${qs}`;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 2000);
  try {
    const upstream = await fetch(url, {
      method: req.method,
      headers: { "Content-Type": "application/json", "X-Auxel-Service-Token": getAssessmentServiceToken() ?? "" },
      body: req.method === "GET" || req.method === "HEAD" ? undefined : JSON.stringify(req.body),
      signal: ac.signal,
    });
    const text = await upstream.text();
    res.status(upstream.status);
    if (text) {
      try {
        res.json(JSON.parse(text));
      } catch {
        res.send(text);
      }
    } else {
      res.end();
    }
  } catch (err) {
    logger.error(
      { event_type: "assessment_proxy", err: err instanceof Error ? err.message : String(err) },
      "assessment proxy failed",
    );
    res.status(502).json({ message: "assessment-service unreachable" });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * S3: Session AuthZ stays on the monolith. assessment-service is not a public
 * unauthenticated child API. Proxy only after requireAuth + child access checks.
 */
export function registerAssessmentProxyRoutes(app: Express): void {
  app.get(api.skillAssessment.getLatest.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = api.skillAssessment.getLatest.query?.safeParse(req.query);
    if (parsed && !parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
    }
    const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
    const childProfile = await storage.getChildProfile(childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (!(await assertChildAccess(req, res, storage, childProfile.userId, childId, "read"))) {
      return;
    }
    await forwardToAssessmentService(req, res, "/v1/skill-assessments/latest");
  });

  app.post(api.skillAssessment.submit.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    let childId: number;
    try {
      const input = api.skillAssessment.submit.input.parse(req.body);
      childId = await resolveRequestedChildId(req, input.childId);
    } catch {
      return res.status(400).json({ message: "Invalid body" });
    }
    const childProfile = await storage.getChildProfile(childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (!assertOwnsChild(req.sessionUser!.id, childProfile.userId, res)) return;
    await forwardToAssessmentService(req, res, "/v1/skill-assessments");
  });

  app.post(api.assessmentAnalyze.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    let childId: number;
    try {
      const input = api.assessmentAnalyze.input.parse(req.body);
      childId = await resolveRequestedChildId(req, input.childId);
    } catch {
      return res.status(400).json({ message: "Invalid body" });
    }
    const childProfile = await storage.getChildProfile(childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    // F-001 / R1: write AuthZ for analyze persist
    if (!(await assertChildAccess(req, res, storage, childProfile.userId, childId, "write"))) {
      return;
    }
    await forwardToAssessmentService(req, res, "/v1/assessment/analyze");
  });

  app.get("/api/assessment/item-bank", async (req, res) => {
    if (!requireAuth(req, res)) return;
    await forwardToAssessmentService(req, res, "/v1/assessment/item-bank");
  });
}
