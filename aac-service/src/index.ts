import { createApp } from "./app";
import { logger } from "./log";
import { assertServiceTokenPolicy, serviceTokenFromEnv } from "./serviceAuth";
import { resolveListenHost } from "./listenHost";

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
const host = resolveListenHost();
const server = app.listen(port, host, () => {
  logger.info({ port, host, service: "aac-service" }, "aac-service listening");
});

function shutdown(): void {
  server.close(() => process.exit(0));
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
