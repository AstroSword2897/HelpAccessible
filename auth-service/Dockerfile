# auth-service image (B6)
# Build from the repo root:
#   docker build -f auth-service/Dockerfile -t auxel-auth .

FROM node:20-alpine

WORKDIR /app

# Minimal package.json so /app is treated as ESM (mirrors the monorepo root).
# This lets shared/ code that uses "type": "module" resolve correctly.
RUN printf '{"private":true,"type":"module"}\n' > /app/package.json

# Copy only the files needed for dependency installation first (better layer caching)
COPY auth-service/package.json auth-service/package-lock.json ./auth-service/
COPY shared ./shared

WORKDIR /app/auth-service

# Install production dependencies only.
# tsx is a runtime dependency (used by the launcher), so it stays with --omit=dev.
RUN npm ci --omit=dev \
  && ln -s /app/auth-service/node_modules /app/node_modules

# Copy the rest of the service source
COPY auth-service .

# Bind to all interfaces inside the container.
# Host-side publish should still be restricted to loopback.
ENV LISTEN_HOST=0.0.0.0

EXPOSE 4001

# Drop privileges
USER node

# AUTH_SERVICE_TOKEN is required at runtime on non-loopback binds.
# The service itself refuses to start without it.
CMD ["node", "--import", "tsx", "src/index.ts"]
