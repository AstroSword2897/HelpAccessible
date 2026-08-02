# syntax=docker/dockerfile:1
# AuXel Node app (API + built SPA).
# Build: docker compose --profile app build app
#        docker build -t auxel-app .
FROM node:22-bookworm-slim AS build
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build && npm prune --omit=dev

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
