# Orange DigiTwin image.
# Built for the offline check environment: no apt, no curl, no BuildKit mounts,
# no npm settings changed. The base image brings a package cache through npm settings.
ARG NODE_IMAGE=node:24.24.0-trixie-slim

# Base: full install (dependencies + dev) for building the web bundle and the api bundles.
FROM ${NODE_IMAGE} AS base
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci

# Build: compile the frontend (apps/web/dist) and the api bundles (apps/api/dist).
FROM base AS build
COPY tsconfig.base.json tsconfig.json vitest.config.ts ./
COPY packages ./packages
COPY apps ./apps
COPY data ./data
COPY docs/diagrams ./docs/diagrams
RUN npm run build

# Production dependencies only: dev packages (typescript, vite, vitest, tsx, drizzle-kit, @types/*) are not installed.
FROM ${NODE_IMAGE} AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --omit=dev

# Runtime: one image used by the migrate, app and sim services.
# Runs as the non-root "node" user; contains only built JavaScript, no .ts/.tsx source.
FROM ${NODE_IMAGE} AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY --from=build /app/apps/api/dist ./apps/api/dist
USER node
EXPOSE 8080
CMD ["node", "apps/api/dist/server.js"]