import { createApp } from "./app";
import { logger } from "./log";
import { assertDatabaseTlsPolicy, assertTransportPolicy } from "./security/databaseTlsPolicy";

// B4: refuse to start if production would reach its database without full TLS verification.
try {
  assertDatabaseTlsPolicy();
  assertTransportPolicy();
} catch {
  process.exit(1);
}

const port = parseInt(process.env.PORT || "4001", 10);
const app = createApp();

const server = app.listen(port, "127.0.0.1", () => {
  logger.info({ port, service: "auth-service" }, "auth-service listening");
});

function shutdown(): void {
  server.close(() => process.exit(0));
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
