FROM node:22-alpine
WORKDIR /app
# assessment-service imports TypeScript from ../shared. Two things make that work at runtime:
# - /app/package.json marks /app/shared as ESM (the repo root does this outside the image);
# - /app/node_modules points at the service's install, so bare imports in /app/shared (zod)
#   resolve the same way they do for /app/assessment-service.
RUN printf '{"private":true,"type":"module"}\n' > /app/package.json
COPY assessment-service/package.json assessment-service/package-lock.json ./assessment-service/
COPY shared ./shared
WORKDIR /app/assessment-service
# tsx is a runtime dependency (it is the launcher), so --omit=dev keeps it and nothing is
# fetched from the network when the container starts.
RUN npm ci --omit=dev && ln -s /app/assessment-service/node_modules /app/node_modules
COPY assessment-service .
# Bind all interfaces inside the container; the service then refuses to start without
# ASSESSMENT_SERVICE_TOKEN (shared/service-auth/policy.ts).
ENV LISTEN_HOST=0.0.0.0
EXPOSE 4004
# Run unprivileged. The service writes nothing to disk (in-memory store); tsx caches in /tmp.
USER node
CMD ["node", "--import", "tsx", "src/index.ts"]
