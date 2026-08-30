import type { Express, Request, Response } from "express";
import { getAacServiceUrl, isAacViaService } from "../aacServiceClient";
import { logger } from "../log";

/**
 * Same-origin proxy so the tablet can call /api/aac/* without a separate browser CORS origin.
 * Used when AAC_VIA_SERVICE is on and AAC_SERVICE_URL is set.
 */
export function registerAacProxyRoutes(app: Express): void {
  app.use("/api/aac", async (req: Request, res: Response) => {
    const base = getAacServiceUrl();
    if (!base || !isAacViaService()) {
      res.status(404).json({ message: "aac-service not enabled" });
      return;
    }
    const url = `${base}${req.path.startsWith("/v1") ? req.path : `/v1${req.path}`}${req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : ""}`;
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 2000);
    try {
      const upstream = await fetch(url, {
        method: req.method,
        headers: { "Content-Type": "application/json", "Idempotency-Key": String(req.header("idempotency-key") ?? "") },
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
      logger.error({ event_type: "aac_proxy", err: err instanceof Error ? err.message : String(err) }, "aac proxy failed");
      res.status(502).json({ message: "aac-service unreachable" });
    } finally {
      clearTimeout(timer);
    }
  });
}
