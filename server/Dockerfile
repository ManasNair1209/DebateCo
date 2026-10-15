# Cloud Run Dockerfile for DebateCo API
FROM node:20-alpine

WORKDIR /app

# Copy package files and install deps
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev

# Copy source
COPY src/ ./src/

# Non-root user for security
RUN addgroup -S debateco && adduser -S debateco -G debateco
USER debateco

EXPOSE 8080

# Cloud Run uses PORT env var (defaults to 8080)
ENV PORT=8080
ENV NODE_ENV=production

CMD ["node", "src/index.js"]
