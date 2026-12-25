import type { Express } from "express";
import type { Server } from "http";
import { storage } from "./storage";
import { apiRateLimit } from "./security/rateLimit";
import { getRuntimeSessionStore } from "./sessionStore";
import { createMailgunReceivingAdapter } from "./mail/providers/mailgunAdapter";
import { registerPhase4Routes } from "./registerPhase4Routes";
import { sessionMiddleware } from "./routes/httpContext";
import { childModeGate } from "./security/childModeGate";
import { healthBody } from "./release";
import { registerAuthRoutes } from "./routes/registerAuthRoutes";
import { registerChildModeRoutes } from "./routes/registerChildModeRoutes";
import { registerChildProfileRoutes } from "./routes/registerChildProfileRoutes";
import { registerParentalControlsRoutes } from "./routes/registerParentalControlsRoutes";
import { registerVoiceRoutes } from "./routes/registerVoiceRoutes";
import { registerAdaptiveRoutes } from "./routes/registerAdaptiveRoutes";
import { registerSessionTabletRoutes } from "./routes/registerSessionTabletRoutes";
import { registerAacProxyRoutes } from "./routes/registerAacProxyRoutes";
import { registerBehaviorRoutes } from "./routes/registerBehaviorRoutes";
import { registerRuleEffectivenessRoutes } from "./routes/registerRuleEffectivenessRoutes";
import { registerEvidenceFeedbackRoutes } from "./routes/registerEvidenceFeedbackRoutes";
import { registerOutcomeReportRoutes } from "./routes/registerOutcomeReportRoutes";
import { registerTherapistReviewRoutes } from "./routes/registerTherapistReviewRoutes";
import { registerTileIconRoutes } from "./routes/registerTileIconRoutes";
import { registerAssessmentRoutes } from "./routes/registerAssessmentRoutes";
import { registerAssessmentProxyRoutes } from "./routes/registerAssessmentProxyRoutes";
import { isAssessmentViaService, getAssessmentServiceUrl } from "./assessmentServiceClient";
import { registerMailRoutes } from "./routes/registerMailRoutes";
import { registerPlaytimeSessionRoutes } from "./routes/registerPlaytimeSessionRoutes";
import { registerPlaytimeSettingsRoutes } from "./routes/registerPlaytimeSettingsRoutes";
import { registerLearnAndPlayRoutes } from "./routes/registerLearnAndPlayRoutes";
import { registerPlaytimeWorldStateRoutes } from "./routes/registerPlaytimeWorldStateRoutes";
import { registerPlayCommRoutes } from "./routes/registerPlayCommRoutes";
import { registerInstructionalSafetyRoutes } from "./routes/registerInstructionalSafetyRoutes";
import { registerSyntheticRoutes } from "./routes/registerSyntheticRoutes";
import { readinessHandler } from "./readiness";

export async function registerRoutes(httpServer: Server, app: Express): Promise<Server> {
  app.get("/health", (_req, res) => {
    res.json(healthBody());
  });
  app.get("/ready", readinessHandler);

  getRuntimeSessionStore();
  createMailgunReceivingAdapter();
  app.use(sessionMiddleware);
  app.use("/api", apiRateLimit);
  app.use("/api", childModeGate);

  registerAuthRoutes(app);
  registerChildModeRoutes(app);
  registerChildProfileRoutes(app);
  registerParentalControlsRoutes(app);
  registerVoiceRoutes(app);
  registerAdaptiveRoutes(app);
  registerAacProxyRoutes(app);
  registerSessionTabletRoutes(app);
  registerBehaviorRoutes(app);
  registerRuleEffectivenessRoutes(app);
  registerEvidenceFeedbackRoutes(app);
  registerOutcomeReportRoutes(app);
  registerTherapistReviewRoutes(app);
  registerTileIconRoutes(app);
  if (isAssessmentViaService() && getAssessmentServiceUrl()) {
    registerAssessmentProxyRoutes(app);
  } else {
    registerAssessmentRoutes(app);
  }
  registerMailRoutes(app);
  registerPlaytimeSessionRoutes(app);
  registerPlaytimeSettingsRoutes(app);
  registerLearnAndPlayRoutes(app);
  registerPlaytimeWorldStateRoutes(app);
  registerPlayCommRoutes(app);
  registerInstructionalSafetyRoutes(app);
  registerSyntheticRoutes(app);

  registerPhase4Routes(app, storage);

  app.get("/api", (_req, res) => {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "API route not found" } });
  });
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "API route not found" } });
  });

  return httpServer;
}
