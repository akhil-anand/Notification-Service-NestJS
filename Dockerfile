FROM node:24-bookworm-slim AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
FROM base AS build
ENV HUSKY=0
COPY package*.json ./
RUN npm ci --ignore-scripts --no-audit
COPY prisma.config.js ./
COPY prisma ./prisma
COPY scripts ./scripts
COPY src ./src
RUN npm run build
FROM build AS production-deps
RUN npm prune --omit=dev --ignore-scripts --no-audit
FROM base AS runtime
ARG SOURCE_URL=https://github.com/akhil-anand/Notification-Service-NestJS
LABEL org.opencontainers.image.source=$SOURCE_URL
ENV NODE_ENV=production
COPY --from=production-deps /app/node_modules ./node_modules
COPY --from=build /app/package.json ./
COPY --from=build /app/src ./src
COPY --from=build /app/scripts/worker-health.js ./scripts/
RUN chown node:node /app
USER node
EXPOSE 3100
HEALTHCHECK --interval=10s --timeout=4s --retries=5 CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3100)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","src/main.js"]
