/**
 * Request body parsing for the whole app (server/index.ts): a path-aware JSON limit and urlencoded forms.
 *
 * Sweep B-8: the two voice paths accept JSON bodies of about 104 MB (jsonBodyLimit.ts). The parser used to buffer and
 * parse those before any route checked the session, so anyone could make the server parse 104 MB per request without
 * signing in. On those paths the session is now resolved first (the same sessionMiddleware the routes use). Without a
 * valid one the request gets 401, the connection is closed, and the body is never buffered or parsed. Every other path
 * is unchanged: its routes decide auth, under the 100kb default.
 */
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { isLargeJsonBodyPath, jsonBodyLimitForPath, urlencodedBodyLimit } from "./jsonBodyLimit";
import { sessionMiddleware } from "../routes/httpContext";

type ResolveSession = (req: Request, res: Response, next: NextFunction) => unknown;

/** Refuses an anonymous request to a large-body path before its body is read. */
export function requireSessionBeforeLargeBody(resolveSession: ResolveSession = sessionMiddleware) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!isLargeJsonBodyPath(req.path)) return next();
    try {
      await new Promise<void>((resolve, reject) => {
        Promise.resolve(resolveSession(req, res, (err?: unknown) => (err ? reject(err) : resolve()))).catch(reject);
      });
    } catch (err) {
      return next(err);
    }
    if (!req.sessionUser) {
      // Stop the upload: closing the connection means the rest of the body is not received.
      res.set("Connection", "close");
      res.status(401).json({ message: "Unauthorized" });
      return;
    }
    next();
  };
}

export function installBodyParsers(app: Express): void {
  app.use(requireSessionBeforeLargeBody());
  app.use((req, res, next) => {
    express.json({
      limit: jsonBodyLimitForPath(req.path),
      verify: (reqInner, _res, buf) => {
        (reqInner as { rawBody?: unknown }).rawBody = buf;
      },
    })(req, res, next);
  });
  app.use(express.urlencoded({ extended: false, limit: urlencodedBodyLimit() }));
}
