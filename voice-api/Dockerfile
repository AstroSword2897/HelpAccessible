# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS build
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY shared ./shared
COPY voice-api ./voice-api
RUN npm run build:voice-api

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    VOICE_API_HOST=0.0.0.0 \
    VOICE_API_PORT=8090

RUN useradd --create-home --uid 10001 voiceapi

COPY --from=build --chown=voiceapi:voiceapi /app/dist/voice-api.cjs ./dist/voice-api.cjs

USER voiceapi
EXPOSE 8090

HEALTHCHECK --interval=10s --timeout=5s --start-period=10s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.VOICE_API_PORT||8090)+'/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/voice-api.cjs"]
