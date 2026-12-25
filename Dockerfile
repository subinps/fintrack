# Stage 1: Build Frontend
FROM node:20-alpine as frontend-build
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ .
RUN npm run build

# Stage 2: Build Backend
FROM node:20-alpine as backend-build
# hadolint ignore=DL3018
# apk packages stay unpinned on purpose: node:20-alpine tracks Alpine point
# releases, and pinning a version here breaks every rebuild once that package
# is bumped upstream. The base image digest is the pin that matters.
RUN apk add --no-cache openssl libc6-compat
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci
COPY backend/prisma ./prisma
RUN npx prisma generate
COPY backend/tsconfig.json ./
COPY backend/src ./src
RUN npm run build \
  && npm prune --omit=dev \
  && rm -rf node_modules/.cache \
  && find node_modules -type f \( -name '*.map' -o -name '*.md' \) -delete

# Stage 3: Production
FROM node:20-alpine
# hadolint ignore=DL3018
RUN apk add --no-cache openssl libc6-compat
WORKDIR /app
ENV NODE_ENV=production

# Copy backend build and dependencies
COPY --from=backend-build --chown=node:node /app/backend/dist ./dist
COPY --from=backend-build --chown=node:node /app/backend/node_modules ./node_modules
COPY --from=backend-build --chown=node:node /app/backend/package*.json ./
COPY --from=backend-build --chown=node:node /app/backend/prisma ./prisma
COPY --chown=node:node backend/scripts ./scripts

# Copy frontend build to public folder served by backend
COPY --from=frontend-build --chown=node:node /app/frontend/dist ./public

# Prepare non-root uploads directory with restrictive permissions
RUN mkdir -p /app/uploads && chown -R node:node /app/uploads && chmod 700 /app/uploads

USER node

# Expose port
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# Start server (set RUN_MIGRATIONS_ON_BOOT=false when syncing schema in a dedicated pre-deploy step)
CMD ["sh", "-c", "if [ \"${RUN_MIGRATIONS_ON_BOOT:-true}\" = \"true\" ]; then npx prisma db push --skip-generate; fi && exec node dist/index.js"]