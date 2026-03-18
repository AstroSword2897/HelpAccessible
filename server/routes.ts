import type { Express, Request, Response, NextFunction } from "express";
import type { Server } from "http";
import { randomBytes } from "crypto";
import { storage } from "./storage";
import { api, authApi } from "@shared/routes";
import { z } from "zod";
import { hashPassword, verifyPassword, verifyRecaptchaV3, verifyRecaptchaV2 } from "./auth";

const SESSION_COOKIE = "auxel_session";
const SESSION_DAYS = 30;

declare global {
  namespace Express {
    interface Request {
      sessionUser?: { id: number; email: string; name: string };
      defaultChildId?: number | null;
    }
  }
}

function parseCookie(header: string | undefined): Record<string, string> {
  if (!header) return {};
  return Object.fromEntries(
    header.split(";").map((s) => {
      const [k, v] = s.trim().split("=");
      return [k?.trim() ?? "", decodeURIComponent((v ?? "").trim())];
    }).filter(([k]) => k)
  );
}

async function ensureMvpData(): Promise<{ id: number }> {
  let user = await storage.getFirstUser();
  if (!user) {
    user = await storage.createUser({
      email: "default@auxel.local",
      passwordHash: hashPassword("password"),
      name: "Default Caregiver",
    });
  }

  const children = await storage.getChildProfilesByUserId(user.id);
  let profile = children[0];
  if (!profile) {
    profile = await storage.createChildProfile({
      userId: user.id,
      name: "Alex",
      avatar: "alex.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
      sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
    });
  }

  const existingPrompts = await storage.getPrompts();
  if (existingPrompts.length === 0) {
    for (const p of [
      { skillCategory: "social", promptText: "Greet someone", options: ["Hello", "Goodbye", "Wait"], expectedResponse: "Hello", complexityLevel: 1 },
      { skillCategory: "communication", promptText: "Request a toy", options: ["Toy", "Food", "Drink"], expectedResponse: "Toy", complexityLevel: 1 },
      { skillCategory: "communication", promptText: "Ask for help opening a jar", options: ["Help", "Stop", "Bathroom"], expectedResponse: "Help", complexityLevel: 2 },
      { skillCategory: "emotional-regulation", promptText: "Tell someone you need a break", options: ["Stop", "More", "Hello"], expectedResponse: "Stop", complexityLevel: 2 },
    ]) {
      await storage.createPrompt({ ...p, isActive: true });
    }
  }

  return { id: profile.id };
}

async function sessionMiddleware(req: Request, _res: Response, next: NextFunction) {
  const cookies = parseCookie(req.headers.cookie);
  const token = cookies[SESSION_COOKIE];
  if (token) {
    const session = await storage.getSessionByToken(token);
    if (session) {
      req.sessionUser = { id: session.user.id, email: session.user.email, name: session.user.name };
      const children = await storage.getChildProfilesByUserId(session.user.id);
      req.defaultChildId = children[0]?.id ?? null;
    }
  }
  next();
}

function requireAuth(req: Request, res: Response): req is Request & { sessionUser: NonNullable<Request["sessionUser"]> } {
  if (!req.sessionUser) {
    res.status(401).json({ message: "Not signed in" });
    return false;
  }
  return true;
}

async function resolveChildId(req: Request): Promise<number> {
  if (req.sessionUser && req.defaultChildId != null) return req.defaultChildId;
  throw Object.assign(new Error("No child profile found"), { status: 404 });
}

export async function registerRoutes(httpServer: Server, app: Express): Promise<Server> {
  app.use(sessionMiddleware);

  // —— Auth: signup ——
  app.post(authApi.signup.path, async (req, res) => {
    try {
      const { email, password, name, recaptchaToken, recaptchaV2Token } = authApi.signup.input.parse(req.body);
      const hasV3 = Boolean(process.env.RECAPTCHA_SECRET_KEY);
      const hasV2 = Boolean(process.env.RECAPTCHA_V2_SECRET_KEY);
      if (hasV3) {
        const v3 = await verifyRecaptchaV3(recaptchaToken ?? "", "signup");
        if (!v3.success) return res.status(400).json({ message: "reCAPTCHA verification failed." });
      }
      if (hasV2) {
        const v2 = await verifyRecaptchaV2(recaptchaV2Token ?? "");
        if (!v2.success) return res.status(400).json({ message: "Please complete the reCAPTCHA checkbox." });
      }
      const existing = await storage.getUserByEmail(email);
      if (existing) return res.status(409).json({ message: "An account with this email already exists." });
      const token = randomBytes(32).toString("hex");
      const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
      const { user } = await storage.createUserWithChildAndSession({
        user: {
          email: email.toLowerCase(),
          passwordHash: hashPassword(password),
          name: name ?? "Caregiver",
        },
        childProfile: {
          name: "My child",
          avatar: "default-avatar.png",
          theme: "calm",
          complexityLevel: 1,
          interfaceType: "hybrid",
          sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
        },
        session: { userId: 0, token, expiresAt },
      });
      res.cookie(SESSION_COOKIE, token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
        path: "/",
      });
      res.status(201).json({ user: { id: user.id, email: user.email, name: user.name } });
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.errors[0].message });
      res.status(500).json({ message: "Signup failed" });
    }
  });

  // —— Auth: login ——
  app.post(authApi.login.path, async (req, res) => {
    try {
      const { email, password, recaptchaToken, recaptchaV2Token } = authApi.login.input.parse(req.body);
      const hasV3 = Boolean(process.env.RECAPTCHA_SECRET_KEY);
      const hasV2 = Boolean(process.env.RECAPTCHA_V2_SECRET_KEY);
      if (hasV3) {
        const v3 = await verifyRecaptchaV3(recaptchaToken ?? "", "login");
        if (!v3.success) return res.status(400).json({ message: "reCAPTCHA verification failed." });
      }
      if (hasV2) {
        const v2 = await verifyRecaptchaV2(recaptchaV2Token ?? "");
        if (!v2.success) return res.status(400).json({ message: "Please complete the reCAPTCHA checkbox." });
      }
      const user = await storage.getUserByEmail(email);
      if (!user || !verifyPassword(password, user.passwordHash)) {
        return res.status(401).json({ message: "Invalid email or password." });
      }
      const token = randomBytes(32).toString("hex");
      const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
      await storage.createSession({ userId: user.id, token, expiresAt });
      res.cookie(SESSION_COOKIE, token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
        path: "/",
      });
      res.json({ user: { id: user.id, email: user.email, name: user.name } });
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.errors[0].message });
      res.status(500).json({ message: "Login failed" });
    }
  });

  app.post(authApi.logout.path, async (req, res) => {
    const cookies = parseCookie(req.headers.cookie);
    const token = cookies[SESSION_COOKIE];
    if (token) await storage.deleteSession(token);
    res.clearCookie(SESSION_COOKIE, { path: "/" });
    res.json({ ok: true });
  });

  app.get(authApi.me.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const children = await storage.getChildProfilesByUserId(req.sessionUser.id);
    res.json({
      user: req.sessionUser,
      children: children.map((c) => ({ id: c.id, name: c.name })),
      defaultChildId: req.defaultChildId ?? children[0]?.id ?? null,
    });
  });

  app.patch(authApi.updateProfile.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const input = authApi.updateProfile.input.parse(req.body);
      const updated = await storage.updateUser(req.sessionUser.id, input);
      if (!updated) return res.status(404).json({ message: "User not found" });
      res.json({ user: { id: updated.id, email: updated.email, name: updated.name } });
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.errors[0].message });
      res.status(500).json({ message: "Update failed" });
    }
  });

  app.post(authApi.changePassword.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const { currentPassword, newPassword } = authApi.changePassword.input.parse(req.body);
      const user = await storage.getUserById(req.sessionUser.id);
      if (!user || !verifyPassword(currentPassword, user.passwordHash)) {
        return res.status(400).json({ message: "Current password is incorrect." });
      }
      await storage.updateUser(req.sessionUser.id, { passwordHash: hashPassword(newPassword) });
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.errors[0].message });
      res.status(500).json({ message: "Change password failed" });
    }
  });

  app.get(authApi.listChildren.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const children = await storage.getChildProfilesByUserId(req.sessionUser.id);
    res.json(children.map((c) => ({ id: c.id, name: c.name })));
  });

  app.post(authApi.createChild.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const { name } = authApi.createChild.input.parse(req.body);
      const child = await storage.createChildProfile({
        userId: req.sessionUser.id,
        name,
        avatar: "default-avatar.png",
        theme: "calm",
        complexityLevel: 1,
        interfaceType: "hybrid",
        sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
      });
      res.status(201).json({ id: child.id, name: child.name });
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.errors[0].message });
      res.status(500).json({ message: "Create child failed" });
    }
  });

  // —— Child profile (session-aware) ——
  app.get(api.childProfile.get.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const childId = await resolveChildId(req);
    const profile = await storage.getChildProfile(childId);
    if (!profile) return res.status(404).json({ message: "Profile not found" });
    res.json(profile);
  });

  app.put(api.childProfile.update.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const childId = await resolveChildId(req);
      const input = api.childProfile.update.input.parse(req.body);
      const profile = await storage.updateChildProfile(childId, input);
      if (!profile) return res.status(404).json({ message: "Profile not found" });
      res.json(profile);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  // —— Session logs (session-aware) ——
  app.get(api.sessionLogs.list.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const childId = await resolveChildId(req);
    const parsed = api.sessionLogs.list.query?.safeParse(req.query);
    const limit = parsed?.success ? parsed.data?.limit : undefined;
    const offset = parsed?.success ? parsed.data?.offset : undefined;
    const logs = await storage.getSessionLogs(childId, { limit, offset });
    res.json(logs);
  });

  app.post(api.sessionLogs.create.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const childId = await resolveChildId(req);
      const input = api.sessionLogs.create.input.parse(req.body);
      const log = await storage.createSessionLog({ ...input, childId });
      res.status(201).json(log);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  // —— Prompts (session-aware) ——
  app.get(api.prompts.list.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    await ensureMvpData();
    const promptsList = await storage.getPrompts();
    res.json(promptsList);
  });

  // —— Skill assessment (session-aware) ——
  app.get(api.skillAssessment.getLatest.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const childId = await resolveChildId(req);
    const latest = await storage.getLatestSkillAssessment(childId);
    res.json(latest ?? null);
  });

  app.post(api.skillAssessment.submit.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const childId = await resolveChildId(req);
      const input = api.skillAssessment.submit.input.parse(req.body);
      const assessment = await storage.createSkillAssessment({ ...input, childId });
      res.status(201).json(assessment);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      const message = err instanceof Error ? err.message : "Internal Server Error";
      console.error("[skill-assessment]", err);
      res.status(500).json({ message });
    }
  });

  // —— Assessment analyze ——
  app.post(api.assessmentAnalyze.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const { scaleAnswers, freeResponses } = api.assessmentAnalyze.input.parse(req.body);
      const apiKey = process.env.OPENAI_API_KEY;
      let summary: string;
      let suggestedDomainScores: Record<string, number> | undefined;
      let suggestedSupportLevel: number | undefined;

      if (apiKey) {
        const prompt = `You are an autism support assessor. Based on the following caregiver assessment data, provide a brief, professional summary of support needs (communication, social, adaptive, play, physical, advanced) and recommend a support tier. Do not diagnose. Use plain language for caregivers.

Scale answers (1=limited, 2=emerging, 3=consistent): ${JSON.stringify(scaleAnswers)}

Free-text responses: ${JSON.stringify(freeResponses)}

Respond with a JSON object only: { "summary": "2-4 sentences", "suggestedDomainScores": { "communication": 1-3, "social": 1-3, "adaptive": 1-3, "play": 1-3, "physical": 1-3, "advanced": 1-3 }, "suggestedSupportLevel": 1 or 2 or 3 }`;

        const openaiRes = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ model: "gpt-4o-mini", messages: [{ role: "user", content: prompt }], temperature: 0.3 }),
        });
        if (!openaiRes.ok) {
          const errText = await openaiRes.text();
          return res.status(502).json({ message: `LLM error: ${errText.slice(0, 200)}` });
        }
        const data = (await openaiRes.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const content = data.choices?.[0]?.message?.content?.trim() ?? "";
        const parsed = JSON.parse(content.replace(/^```json?\s*|\s*```$/g, "")) as {
          summary?: string;
          suggestedDomainScores?: Record<string, number>;
          suggestedSupportLevel?: number;
        };
        summary = parsed.summary ?? "Summary not generated.";
        suggestedDomainScores = parsed.suggestedDomainScores;
        suggestedSupportLevel = parsed.suggestedSupportLevel;
      } else {
        const vals = Object.values(scaleAnswers).filter((v) => typeof v === "number");
        const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 2;
        const tier = avg <= 1.5 ? 3 : avg <= 2.5 ? 2 : 1;
        const freeText = Object.entries(freeResponses ?? {})
          .filter(([, v]) => v?.trim())
          .map(([k, v]) => `${k}: ${(v as string).slice(0, 80)}...`)
          .join("; ");
        summary = `Based on the scale answers (average ${avg.toFixed(1)}), support needs align with tier ${tier}. ${freeText ? `Caregiver notes: ${freeText}` : "No free-text notes provided."} Set OPENAI_API_KEY for an AI-generated summary.`;
        suggestedSupportLevel = tier;
      }

      res.json(api.assessmentAnalyze.responses[200].parse({ summary, suggestedDomainScores, suggestedSupportLevel }));
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      const message = err instanceof Error ? err.message : "Analysis failed";
      console.error("[assessment/analyze]", err);
      res.status(500).json({ message });
    }
  });

  return httpServer;
}
