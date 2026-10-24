# syntax=docker/dockerfile:1
# AuXel Node app (API + built SPA).
# Build: AUXEL_BUILD_SHA=$(git rev-parse HEAD) docker compose --profile app build app
#        docker build --build-arg AUXEL_BUILD_SHA=$(git rev-parse HEAD) -t auxel-app .
FROM node:22-bookworm-slim AS build
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
# .git is not in the build context, so the commit cannot be read here: pass it in. It is stamped into the
# bundle and served by GET /health { release }, which is how a deploy or rollback is verified.
#   docker build --build-arg AUXEL_BUILD_SHA=$(git rev-parse HEAD) -t auxel-app .
ARG AUXEL_BUILD_SHA=""
ENV AUXEL_BUILD_SHA=$AUXEL_BUILD_SHA
RUN npm run build && npm prune --omit=dev

# Release migration job (B3): migrations/ + the runner + psql only, from the same commit as the app.
# Run it before starting the new app version; see docs/OPERATIONS.md.
#   docker build --target migrate -t auxel-migrate .
#   docker run --rm -e DATABASE_URL=... auxel-migrate
# It sits before `runner` so a plain `docker build` still produces the app image (the last stage).
FROM debian:bookworm-slim AS migrate
RUN apt-get update \
  && apt-get install -y --no-install-recommends postgresql-client ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && useradd --create-home --uid 10001 auxel
WORKDIR /app
COPY --chown=auxel:auxel migrations ./migrations
COPY --chown=auxel:auxel scripts/migrate.sh scripts/release-migrate.sh ./scripts/
USER auxel
ENTRYPOINT ["bash", "scripts/release-migrate.sh"]

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    LISTEN_HOST=0.0.0.0

RUN useradd --create-home --uid 10001 auxel

COPY --from=build --chown=auxel:auxel /app/package.json /app/package-lock.json ./
COPY --from=build --chown=auxel:auxel /app/node_modules ./node_modules
COPY --from=build --chown=auxel:auxel /app/dist ./dist

USER auxel
EXPOSE 3000

HEALTHCHECK --interval=10s --timeout=5s --start-period=25s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Env (DATABASE_URL, PUBLIC_APP_URL, secrets) via Compose/K8s — do not bake .env into the image.
CMD ["node", "--import", "./dist/instrumentation.cjs", "dist/index.cjs"]
