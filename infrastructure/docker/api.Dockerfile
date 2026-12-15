# syntax=docker/dockerfile:1.7
# API + migration job. esbuild bundles everything into dist/, so the runtime image has no node_modules.
ARG NODE_IMAGE=node:24.22.2-alpine3.24

FROM ${NODE_IMAGE} AS build
WORKDIR /repo
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/api/package.json apps/api/
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile --filter @hub/api...
COPY packages/contracts packages/contracts
COPY apps/api apps/api
RUN pnpm --filter @hub/api run build

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production
RUN apk upgrade --no-cache \
 && mkdir -p /data/uploads && chown node:node /data/uploads \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/api/dist ./dist
COPY --from=build --chown=node:node /repo/apps/api/drizzle ./drizzle
USER node
ENV PORT=3100 STORAGE_DIR=/data/uploads
EXPOSE 3100
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s CMD wget -qO- http://127.0.0.1:3100/api/health >/dev/null || exit 1
CMD ["node", "dist/main.js"]
