import { z } from 'zod';
import { insertChildProfileSchema, insertSessionLogSchema, insertPromptSchema, insertSkillAssessmentSchema, childProfiles, sessionLogs, prompts, skillAssessments } from './schema';

export const authApi = {
  signup: {
    method: 'POST' as const,
    path: '/api/auth/signup' as const,
    input: z.object({
      email: z.string().email(),
      password: z.string().min(8),
      name: z.string().optional(),
      recaptchaToken: z.string().optional(),
      recaptchaV2Token: z.string().optional(),
    }),
    responses: { 201: z.object({ user: z.any(), token: z.string() }), 400: z.object({ message: z.string() }) },
  },
  login: {
    method: 'POST' as const,
    path: '/api/auth/login' as const,
    input: z.object({
      email: z.string().email(),
      password: z.string(),
      recaptchaToken: z.string().optional(),
      recaptchaV2Token: z.string().optional(),
    }),
    responses: { 200: z.object({ user: z.any(), token: z.string() }), 401: z.object({ message: z.string() }) },
  },
  changePassword: {
    method: 'POST' as const,
    path: '/api/auth/change-password' as const,
    input: z.object({
      currentPassword: z.string(),
      newPassword: z.string().min(8),
    }),
    responses: { 200: z.object({ ok: z.boolean() }), 400: z.object({ message: z.string() }) },
  },
  updateProfile: {
    method: 'PATCH' as const,
    path: '/api/auth/me' as const,
    input: z.object({ name: z.string().min(1).optional() }),
    responses: { 200: z.object({ user: z.any() }) },
  },
  listChildren: {
    method: 'GET' as const,
    path: '/api/children' as const,
    responses: { 200: z.array(z.object({ id: z.number(), name: z.string() })) },
  },
  createChild: {
    method: 'POST' as const,
    path: '/api/children' as const,
    input: z.object({ name: z.string().min(1) }),
    responses: { 201: z.object({ id: z.number(), name: z.string() }) },
  },
  logout: {
    method: 'POST' as const,
    path: '/api/auth/logout' as const,
    responses: { 200: z.object({ ok: z.boolean() }) },
  },
  me: {
    method: 'GET' as const,
    path: '/api/auth/me' as const,
    responses: {
      200: z.object({
        user: z.object({ id: z.number(), email: z.string(), name: z.string() }),
        children: z.array(z.object({ id: z.number(), name: z.string() })),
        defaultChildId: z.number().nullable(),
      }),
      401: z.object({ message: z.string() }),
    },
  },
};

export const errorSchemas = {
  validation: z.object({
    message: z.string(),
    field: z.string().optional(),
  }),
  notFound: z.object({
    message: z.string(),
  }),
  internal: z.object({
    message: z.string(),
  }),
};

export const api = {
  childProfile: {
    get: {
      method: 'GET' as const,
      path: '/api/child-profile' as const,
      responses: {
        200: z.custom<typeof childProfiles.$inferSelect>(),
        404: errorSchemas.notFound,
      },
    },
    update: {
      method: 'PUT' as const,
      path: '/api/child-profile' as const,
      input: insertChildProfileSchema.partial(),
      responses: {
        200: z.custom<typeof childProfiles.$inferSelect>(),
        400: errorSchemas.validation,
      },
    },
  },
  sessionLogs: {
    list: {
      method: 'GET' as const,
      path: '/api/session-logs' as const,
      responses: {
        200: z.array(z.custom<typeof sessionLogs.$inferSelect>()),
      },
    },
    create: {
      method: 'POST' as const,
      path: '/api/session-logs' as const,
      input: insertSessionLogSchema,
      responses: {
        201: z.custom<typeof sessionLogs.$inferSelect>(),
        400: errorSchemas.validation,
      },
    },
  },
  prompts: {
    list: {
      method: 'GET' as const,
      path: '/api/prompts' as const,
      responses: {
        200: z.array(z.custom<typeof prompts.$inferSelect>()),
      },
    },
  },
  skillAssessment: {
    getLatest: {
      method: 'GET' as const,
      path: '/api/skill-assessment' as const,
      responses: {
        200: z.custom<typeof skillAssessments.$inferSelect>().nullable(),
      },
    },
    submit: {
      method: 'POST' as const,
      path: '/api/skill-assessment' as const,
      input: insertSkillAssessmentSchema,
      responses: {
        201: z.custom<typeof skillAssessments.$inferSelect>(),
        400: errorSchemas.validation,
      },
    },
  },
  assessmentAnalyze: {
    method: 'POST' as const,
    path: '/api/assessment/analyze' as const,
    input: z.object({
      scaleAnswers: z.record(z.string(), z.number()),
      freeResponses: z.record(z.string(), z.string()),
    }),
    responses: {
      200: z.object({
        summary: z.string(),
        suggestedDomainScores: z.record(z.string(), z.number()).optional(),
        suggestedSupportLevel: z.number().optional(),
      }),
    },
  },
};

export const authApi = {
  signup: {
    path: '/api/auth/signup' as const,
    input: z.object({
      email: z.string().email(),
      password: z.string().min(8),
      name: z.string().optional(),
      recaptchaToken: z.string().optional(),
      recaptchaV2Token: z.string().optional(),
    }),
  },
  login: {
    path: '/api/auth/login' as const,
    input: z.object({
      email: z.string().email(),
      password: z.string(),
      recaptchaToken: z.string().optional(),
      recaptchaV2Token: z.string().optional(),
    }),
  },
  logout: { path: '/api/auth/logout' as const },
  me: { path: '/api/auth/me' as const },
  updateProfile: {
    path: '/api/auth/me' as const,
    input: z.object({ name: z.string().min(1).max(200) }),
  },
  changePassword: {
    path: '/api/auth/change-password' as const,
    input: z.object({
      currentPassword: z.string(),
      newPassword: z.string().min(8),
    }),
  },
  listChildren: { path: '/api/children' as const },
  createChild: {
    path: '/api/children' as const,
    input: z.object({ name: z.string().min(1).max(200) }),
  },
};

export function buildUrl(path: string, params?: Record<string, string | number>): string {
  let url = path;
  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (url.includes(`:${key}`)) {
        url = url.replace(`:${key}`, String(value));
      }
    });
  }
  return url;
}

export type ChildProfileResponse = z.infer<typeof api.childProfile.get.responses[200]>;
export type ChildProfileUpdateInput = z.infer<typeof api.childProfile.update.input>;
export type SessionLogListResponse = z.infer<typeof api.sessionLogs.list.responses[200]>;
export type SessionLogInput = z.infer<typeof api.sessionLogs.create.input>;
export type PromptsListResponse = z.infer<typeof api.prompts.list.responses[200]>;
export type SkillAssessmentResponse = z.infer<typeof api.skillAssessment.getLatest.responses[200]>;
export type SkillAssessmentInput = z.infer<typeof api.skillAssessment.submit.input>;
export type AssessmentAnalyzeInput = z.infer<typeof api.assessmentAnalyze.input>;
export type AssessmentAnalyzeResponse = z.infer<typeof api.assessmentAnalyze.responses[200]>;