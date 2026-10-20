import { createApp } from "./app";
import { logger } from "./log";
import { assertServiceTokenPolicy, serviceTokenFromEnv } from "./serviceAuth";
import { resolveListenHost } from "./listenHost";
import { assertDatabaseTlsPolicy, assertTransportPolicy } from "./security/databaseTlsPolicy";

// B6: refuse to start without a service token, except local development on loopback.
// B4: refuse to start if production would reach its database or Redis without verified TLS.
const serviceToken = serviceTokenFromEnv();
const host = resolveListenHost();
try {
  const mode = assertServiceTokenPolicy(serviceToken, host);
  assertDatabaseTlsPolicy();
  assertTransportPolicy();
  if (mode === "unauthenticated-dev") {
    logger.info({ service: "auth-service", host }, "AUTH_SERVICE_TOKEN unset: /v1 accepts unauthenticated callers (local dev, loopback only)");
  }
} catch (err) {
  logger.error({ service: "auth-service" }, err instanceof Error ? err.message : String(err));
  process.exit(1);
}

const port = parseInt(process.env.PORT || "4001", 10);
const app = createApp({ serviceToken });

const server = app.listen(port, host, () => {
  logger.info({ port, host, service: "auth-service" }, "auth-service listening");
});

function shutdown(): void {
  server.close(() => process.exit(0));
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
