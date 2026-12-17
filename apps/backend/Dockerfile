FROM node:22.14.0-bookworm-slim AS base

ENV PNPM_HOME=/pnpm
ENV COREPACK_HOME=/pnpm/.corepack
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@10.11.1 --activate
WORKDIR /workspace

FROM base AS dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
COPY apps/backend/package.json apps/backend/package.json
COPY apps/storefront/package.json apps/storefront/package.json
COPY apps/cms/package.json apps/cms/package.json
RUN pnpm install --frozen-lockfile

FROM base AS production-dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
COPY apps/backend/package.json apps/backend/package.json
COPY apps/storefront/package.json apps/storefront/package.json
COPY apps/cms/package.json apps/cms/package.json
RUN pnpm install --frozen-lockfile --prod --filter @petshop/backend...

FROM dependencies AS build
COPY . .
RUN pnpm --filter @petshop/backend build \
  && test -d /workspace/apps/backend/.medusa

FROM node:22.14.0-bookworm-slim AS production-runtime-base
LABEL com.petshop.managed=true
ENV NODE_ENV=production
ENV PNPM_HOME=/pnpm
ENV COREPACK_HOME=/pnpm/.corepack
ENV PATH=/workspace/apps/backend/node_modules/.bin:$PNPM_HOME:$PATH
RUN corepack enable \
  && corepack prepare pnpm@10.11.1 --activate \
  && chown -R node:node "$PNPM_HOME"
WORKDIR /workspace
COPY --from=production-dependencies --chown=node:node /workspace/package.json /workspace/pnpm-lock.yaml /workspace/pnpm-workspace.yaml ./
COPY --from=production-dependencies --chown=node:node /workspace/node_modules ./node_modules
COPY --chown=node:node apps/backend ./apps/backend
COPY --from=production-dependencies --chown=node:node /workspace/apps/backend/node_modules ./apps/backend/node_modules
COPY --from=build --chown=node:node /workspace/apps/backend/.medusa ./apps/backend/.medusa
WORKDIR /workspace/apps/backend/.medusa/server
USER node

FROM production-runtime-base AS migration
CMD ["pnpm", "migration"]

FROM migration AS migration-debug
USER root
COPY docker/scripts/medusa-migration-trace-runtime.cjs /opt/petshop-debug/medusa-migration-trace-runtime.cjs
COPY docker/scripts/medusa-migration-trace.cjs /opt/petshop-debug/medusa-migration-trace.cjs
COPY docker/scripts/patch-medusa-migration-debug.cjs /opt/petshop-debug/patch-medusa-migration-debug.cjs
COPY docker/scripts/tests/medusa-migration-image-smoke.cjs /opt/petshop-debug/medusa-migration-image-smoke.cjs
RUN target="$(find /workspace/node_modules/.pnpm -path '*/@medusajs/modules-sdk/dist/medusa-module.js' -type f -print -quit)" \
  && test -n "$target" \
  && node /opt/petshop-debug/patch-medusa-migration-debug.cjs "$target"
ENV NODE_OPTIONS=--require=/opt/petshop-debug/medusa-migration-trace.cjs
USER node
CMD ["pnpm", "migration"]

FROM production-runtime-base AS runtime
EXPOSE 9000
CMD ["pnpm", "start"]
