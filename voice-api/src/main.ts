import { createVoiceApiApp } from "./app";
import { loadVoiceApiConfig } from "./config";

const config = loadVoiceApiConfig();
const app = createVoiceApiApp(config);
const server = app.listen(config.port, config.host, () => {
  console.log(`voice-api listening on http://${config.host}:${config.port}`);
});

function shutdown(signal: string): void {
  console.log(`voice-api received ${signal}; draining connections`);
  server.close((error) => {
    if (error) {
      console.error(error);
      process.exitCode = 1;
    }
  });
}

process.once("SIGTERM", () => shutdown("SIGTERM"));
process.once("SIGINT", () => shutdown("SIGINT"));
