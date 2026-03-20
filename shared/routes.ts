import { z } from 'zod';
import { insertChildProfileSchema, insertSessionLogSchema, insertPromptSchema, insertSkillAssessmentSchema, childProfiles, sessionLogs, prompts, skillAssessments } from './schema';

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

/** Body for neural TTS (buffering + streaming). Forwarded to Coqui as inference knobs where supported. */
export const voiceSpeakBodySchema = z.object({
  text: z.string().min(1).max(500),
  /** XTTS `inference(..., speed=)` — length scaling (0.5–2). */
  speed: z.number().min(0.5).max(2).optional(),
  /** Sampling temperature; higher = more variable prosody. */
  temperature: z.number().min(0.1).max(1.5).optional(),
  lengthPenalty: z.number().min(0.5).max(2).optional(),
  repetitionPenalty: z.number().min(0.5).max(20).optional(),
  topK: z.number().int().min(1).max(100).optional(),
  topP: z.number().min(0.05).max(1).optional(),
  /** Heuristic preset mapped to temperature on the Python side if `temperature` is unset. */
  emotion: z.enum(['neutral', 'happy', 'serious']).optional(),
});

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
      query: z
        .object({
          limit: z.coerce.number().int().min(1).max(200).default(50),
          offset: z.coerce.number().int().min(0).default(0),
        })
        .partial()
        .optional(),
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
  communicationVoice: {
    upload: {
      method: 'POST' as const,
      path: '/api/communication/voice-sample' as const,
      input: z.object({
        audioBase64: z.string().max(10_000_000),
        mimeType: z.enum(['audio/webm', 'audio/mp4', 'audio/wav', 'audio/ogg']),
      }),
      responses: {
        200: z.custom<typeof childProfiles.$inferSelect>(),
        400: errorSchemas.validation,
        403: z.object({ message: z.string() }),
      },
    },
    get: {
      method: 'GET' as const,
      path: '/api/communication/voice-sample' as const,
    },
  },
  /** Proxies to VOICE_TTS_SERVICE_URL (e.g. Coqui XTTS FastAPI) when configured. */
  voiceSpeak: {
    method: 'POST' as const,
    path: '/api/voice/speak' as const,
    input: voiceSpeakBodySchema,
  },
  /** Same body as `voiceSpeak`; streams framed WAV chunks (see docs/VOICE_ELITE.md). */
  voiceSpeakStream: {
    method: 'POST' as const,
    path: '/api/voice/speak/stream' as const,
    input: voiceSpeakBodySchema,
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
  forgotPassword: {
    path: '/api/auth/forgot-password' as const,
    input: z.object({ email: z.string().email() }),
  },
  resetPassword: {
    path: '/api/auth/reset-password' as const,
    input: z.object({
      token: z.string().min(32),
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
export type VoiceSpeakInput = z.infer<typeof voiceSpeakBodySchema>;