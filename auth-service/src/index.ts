import { createApp } from "./app";
import { logger } from "./log";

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
