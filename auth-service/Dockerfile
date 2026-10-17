# auth-service image (B6). Build from the repo root:
#   docker build -f auth-service/Dockerfile -t auxel-auth .
FROM node:20-alpine
WORKDIR /app
# auth-service imports TypeScript from ../shared. As in aac-service:
# - /app/package.json marks /app/shared as ESM (the repo root does this outside the image);
# - /app/node_modules points at the service's install, so bare imports in /app/shared (zod) resolve.
RUN printf '{"private":true,"type":"module"}\n' > /app/package.json
COPY auth-service/package.json auth-service/package-lock.json ./auth-service/
COPY shared ./shared
WORKDIR /app/auth-service
# tsx is a runtime dependency (the launcher), so --omit=dev keeps it and nothing is fetched at start.
RUN npm ci --omit=dev && ln -s /app/auth-service/node_modules /app/node_modules
COPY auth-service .
# Bind all interfaces inside the container; publish on host loopback only. AUTH_SERVICE_TOKEN is required:
# the service refuses to start without it on a non-loopback bind.
ENV LISTEN_HOST=0.0.0.0
EXPOSE 4001
USER node
CMD ["node", "--import", "tsx", "src/index.ts"]
