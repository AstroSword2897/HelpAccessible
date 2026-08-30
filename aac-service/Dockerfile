FROM node:20-alpine
WORKDIR /app
COPY aac-service/package.json aac-service/package-lock.json* ./aac-service/
COPY shared ./shared
WORKDIR /app/aac-service
RUN npm install --omit=dev
COPY aac-service .
EXPOSE 4002
CMD ["npx", "tsx", "src/index.ts"]
