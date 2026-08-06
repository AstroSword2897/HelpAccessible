# AuXel voice-api

`voice-api` is the authenticated Node boundary in front of the Python XTTS
worker. It preserves the worker's typed HTTP contract while isolating the
monolith from model-process details.

## Required configuration

- `VOICE_API_TOKEN`: bearer token shared only with trusted internal callers.
- `VOICE_TTS_SERVICE_URL`: Python worker base URL, such as
  `http://voice:8080` in Compose.

Optional configuration:

- `VOICE_API_HOST` defaults to `127.0.0.1` outside the container.
- `VOICE_API_PORT` defaults to `8090`.
- `VOICE_API_UPSTREAM_TIMEOUT_MS` defaults to `120000`.

`GET /health` is public for container probes. `/warmup`, `/enroll`,
`/synthesize`, and `/synthesize/stream` require
`Authorization: Bearer <VOICE_API_TOKEN>`.

## Local container run

Set a development-only token in `.env`, then start both layers:

```bash
VOICE_API_TOKEN=replace-me docker compose --profile voice-api up -d --build voice-api
curl http://127.0.0.1:8090/health
curl -X POST http://127.0.0.1:8090/warmup \
  -H 'Authorization: Bearer replace-me'
```

The published port is loopback-only. Production deployments should keep the
service private and inject the token through the platform's secret manager.
Do not place the token in browser code, logs, Grafana labels, or committed env
files.

## Verification

```bash
npm run check
npx vitest run voice-api/src/app.test.ts
npm run build:voice-api
docker compose --profile voice-api build voice-api
```

The monolith remains on its existing in-process path until the separate client
and feature-flag cutover is enabled. This image can therefore be deployed and
health-checked without changing user traffic.
