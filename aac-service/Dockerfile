FROM node:20-alpine
WORKDIR /app
# aac-service imports TypeScript from ../shared. Two things make that work at runtime:
# - /app/package.json marks /app/shared as ESM (the repo root does this outside the image);
# - /app/node_modules points at the service's install, so bare imports in /app/shared (zod)
#   resolve the same way they do for /app/aac-service.
RUN printf '{"private":true,"type":"module"}\n' > /app/package.json
COPY aac-service/package.json aac-service/package-lock.json ./aac-service/
COPY shared ./shared
WORKDIR /app/aac-service
# tsx is a runtime dependency (it is the launcher), so --omit=dev keeps it and nothing is
# fetched from the network when the container starts.
RUN npm ci --omit=dev && ln -s /app/aac-service/node_modules /app/node_modules
COPY aac-service .
# Bind all interfaces inside the container; compose publishes the port on host loopback only.
ENV LISTEN_HOST=0.0.0.0
EXPOSE 4002
# Run unprivileged. The service writes nothing to disk (in-memory store); tsx caches in /tmp.
USER node
CMD ["node", "--import", "tsx", "src/index.ts"]
