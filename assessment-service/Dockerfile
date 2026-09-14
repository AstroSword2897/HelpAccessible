FROM node:20-alpine
WORKDIR /app
COPY assessment-service/package.json assessment-service/package-lock.json* ./assessment-service/
COPY shared ./shared
WORKDIR /app/assessment-service
RUN npm install --omit=dev
COPY assessment-service .
EXPOSE 4003
CMD ["npx", "tsx", "src/index.ts"]
