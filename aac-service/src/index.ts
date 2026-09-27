import { createApp } from "./app";
import { logger } from "./log";
import { assertServiceTokenPolicy, serviceTokenFromEnv } from "./serviceAuth";

const serviceToken = serviceTokenFromEnv();
try {
  assertServiceTokenPolicy(serviceToken);
} catch (err) {
  logger.error({ service: "aac-service" }, err instanceof Error ? err.message : String(err));
  process.exit(1);
}
if (!serviceToken) {
  logger.info({ service: "aac-service" }, "AAC_SERVICE_TOKEN unset: /v1 accepts unauthenticated callers (dev only)");
}

const port = parseInt(process.env.PORT || "4002", 10);
const app = createApp({ serviceToken });
const server = app.listen(port, "127.0.0.1", () => {
  logger.info({ port, service: "aac-service" }, "aac-service listening");
});

function shutdown(): void {
  server.close(() => process.exit(0));
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
