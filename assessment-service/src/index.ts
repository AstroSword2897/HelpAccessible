import { createApp } from "./app";
import { resolveListenHost, resolvePort } from "./config";
import { logger } from "./log";
import { assertServiceTokenPolicy, serviceTokenFromEnv } from "./serviceAuth";

const serviceToken = serviceTokenFromEnv();
const host = resolveListenHost();
try {
  if (assertServiceTokenPolicy(serviceToken, host) === "unauthenticated-dev") {
    logger.info({ service: "assessment-service", host }, "ASSESSMENT_SERVICE_TOKEN unset: /v1 accepts unauthenticated callers (local dev, loopback only)");
  }
} catch (err) {
  logger.error({ service: "assessment-service" }, err instanceof Error ? err.message : String(err));
  process.exit(1);
}

const port = resolvePort();
const app = createApp({ serviceToken });
const server = app.listen(port, host, () => {
  logger.info({ port, host, service: "assessment-service" }, "assessment-service listening");
});

function shutdown(): void {
  server.close(() => process.exit(0));
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
