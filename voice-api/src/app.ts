import { timingSafeEqual } from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import express, { type NextFunction, type Request, type Response } from "express";
import { VOICE_SERVICE_PATHS } from "@shared/voiceServiceClient";
import { registerInternalVoiceRoutes } from "./internalRoutes";

type VoiceApiAppOptions = {
  token: string;
  upstreamUrl: string;
  upstreamTimeoutMs: number;
  fetchImpl?: typeof fetch;
};

const RESPONSE_HEADERS = ["content-type", "content-length", "x-auxel-tts-stream"];

function tokenMatches(expected: string, supplied: string): boolean {
  const expectedBytes = Buffer.from(expected);
  const suppliedBytes = Buffer.from(supplied);
  return (
    expectedBytes.length === suppliedBytes.length &&
    timingSafeEqual(expectedBytes, suppliedBytes)
  );
}

function requireServiceToken(expected: string) {
  return (request: Request, response: Response, next: NextFunction): void => {
    const authorization = request.header("authorization") ?? "";
    const prefix = "Bearer ";
    const supplied = authorization.startsWith(prefix)
      ? authorization.slice(prefix.length)
      : "";
    if (!supplied || !tokenMatches(expected, supplied)) {
      response.status(401).json({ error: "unauthorized" });
      return;
    }
    next();
  };
}

function requireMultipart(request: Request, response: Response, next: NextFunction): void {
  if (!request.is("multipart/form-data")) {
    response.status(415).json({ error: "multipart/form-data is required" });
    return;
  }
  next();
}

export function createVoiceApiApp(options: VoiceApiAppOptions): express.Express {
  const app = express();
  const fetchImpl = options.fetchImpl ?? fetch;
  const requireToken = requireServiceToken(options.token);

  async function forward(
    request: Request,
    response: Response,
    path: string,
    includeBody: boolean,
  ): Promise<void> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.upstreamTimeoutMs);
    request.once("aborted", () => controller.abort());

    try {
      const headers = new Headers();
      const contentType = request.header("content-type");
      if (contentType) headers.set("content-type", contentType);
      const upstream = await fetchImpl(`${options.upstreamUrl}${path}`, {
        method: request.method,
        headers,
        body: includeBody ? (request.body as Buffer) : undefined,
        signal: controller.signal,
      });
      response.status(upstream.status);
      for (const name of RESPONSE_HEADERS) {
        const value = upstream.headers.get(name);
        if (value) response.setHeader(name, value);
      }
      response.setHeader("x-auxel-voice-api", "1");
      if (!upstream.body) {
        response.end();
        return;
      }
      await pipeline(
        Readable.fromWeb(upstream.body as import("node:stream/web").ReadableStream<Uint8Array>),
        response,
      );
    } catch (error) {
      if (!response.headersSent) {
        const timeoutFailure = error instanceof Error && error.name === "AbortError";
        response.status(timeoutFailure ? 504 : 502).json({
          error: timeoutFailure ? "voice upstream timed out" : "voice upstream unavailable",
        });
      } else {
        response.destroy(error instanceof Error ? error : undefined);
      }
    } finally {
      clearTimeout(timeout);
    }
  }

  app.get(VOICE_SERVICE_PATHS.health, (request, response) =>
    void forward(request, response, VOICE_SERVICE_PATHS.health, false),
  );
  app.post(VOICE_SERVICE_PATHS.warmup, requireToken, (request, response) =>
    void forward(request, response, VOICE_SERVICE_PATHS.warmup, false),
  );
  app.post(
    VOICE_SERVICE_PATHS.enroll,
    requireToken,
    requireMultipart,
    express.raw({ type: () => true, limit: "72mb" }),
    (request, response) => void forward(request, response, VOICE_SERVICE_PATHS.enroll, true),
  );
  for (const path of [VOICE_SERVICE_PATHS.synthesize, VOICE_SERVICE_PATHS.synthesizeStream]) {
    app.post(
      path,
      requireToken,
      requireMultipart,
      express.raw({ type: () => true, limit: "7mb" }),
      (request, response) => void forward(request, response, path, true),
    );
  }

  registerInternalVoiceRoutes(app, requireToken);

  app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    const tooLarge =
      typeof error === "object" && error !== null && "type" in error &&
      error.type === "entity.too.large";
    response.status(tooLarge ? 413 : 500).json({
      error: tooLarge ? "voice request exceeds the size limit" : "internal error",
    });
  });
  return app;
}
