FROM node:22-slim AS builder
WORKDIR /app
ENV ASTRO_TELEMETRY_DISABLED=1
COPY package*.json ./
RUN npm ci
COPY astro.config.mjs tsconfig.json ./
COPY src/ src/
COPY public/ public/
COPY scripts/ scripts/
COPY server/ server/
ARG PUBLIC_BASE_URL
ARG GA4_MEASUREMENT_ID
ARG CLARITY_PROJECT_ID
ARG NAVER_SITE_VERIFICATION
RUN npm run validate && npm test && npm run check && npm run build && npm run verify:dist

FROM node:22-slim AS runtime
ARG GIT_SHA=""
ENV LOCALSEAT_GIT_SHA=${GIT_SHA} TZ=Asia/Seoul APP_PORT=8000 NODE_ENV=production STAY_BUDGET_DIR=/app/data/stay-budget
WORKDIR /app
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server ./server
# Allowlist for /api/place-photo: only catalog place IDs are proxied.
COPY --from=builder /app/src/data/google-places.chiangmai.json ./src/data/
RUN mkdir -p /app/data && chown -R 1000:1000 /app
USER 1000:1000
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 CMD node -e "fetch('http://127.0.0.1:8000/api/health',{signal:AbortSignal.timeout(3000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/app.mjs"]
