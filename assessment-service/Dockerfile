FROM node:20-alpine
WORKDIR /app
COPY assessment-service/package.json assessment-service/package-lock.json* ./assessment-service/
COPY shared ./shared
WORKDIR /app/assessment-service
RUN npm install --omit=dev
COPY assessment-service .
# Bind all interfaces inside the container; the service then refuses to start without
# ASSESSMENT_SERVICE_TOKEN (shared/service-auth/policy.ts).
ENV LISTEN_HOST=0.0.0.0
EXPOSE 4004
# Run unprivileged.
USER node
CMD ["npx", "tsx", "src/index.ts"]
