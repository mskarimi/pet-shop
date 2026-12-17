FROM node:22.14.0-bookworm-slim AS base

ENV PNPM_HOME=/pnpm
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

FROM dependencies AS build
COPY apps/cms ./apps/cms
RUN find apps/cms -maxdepth 1 -type f -name '.env*' -delete \
  && pnpm --filter cms exec which strapi \
  && pnpm --filter cms exec strapi version \
  && pnpm --filter cms build
RUN mkdir -p /opt/pet-shop-cms \
  && cp -a apps/cms/. /opt/pet-shop-cms/ \
  && rm -rf /opt/pet-shop-cms/node_modules \
  && find /opt/pet-shop-cms -maxdepth 1 -type f -name '.env*' -delete

FROM base AS production-dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
COPY apps/backend/package.json apps/backend/package.json
COPY apps/storefront/package.json apps/storefront/package.json
COPY apps/cms/package.json apps/cms/package.json
COPY --from=dependencies /pnpm/store /pnpm/store
RUN pnpm install --offline --frozen-lockfile --prod --filter cms... \
  && pnpm --filter cms exec which strapi \
  && pnpm --filter cms exec strapi version

FROM node:22.14.0-bookworm-slim AS runtime
LABEL com.petshop.managed=true
ENV NODE_ENV=production
ENV PNPM_HOME=/pnpm
ENV COREPACK_HOME=/opt/corepack
ENV PATH=/workspace/apps/cms/node_modules/.bin:$PNPM_HOME:$PATH
RUN mkdir -p "$COREPACK_HOME" \
  && corepack enable \
  && corepack prepare pnpm@10.11.1 --activate \
  && chmod -R a+rX "$COREPACK_HOME"
WORKDIR /workspace
COPY --from=production-dependencies --chown=node:node /workspace/package.json /workspace/pnpm-lock.yaml /workspace/pnpm-workspace.yaml ./
COPY --from=production-dependencies --chown=node:node /workspace/node_modules ./node_modules
COPY --from=build --chown=node:node /opt/pet-shop-cms ./apps/cms
COPY --from=production-dependencies --chown=node:node /workspace/apps/cms/node_modules ./apps/cms/node_modules
RUN ln -s /workspace/apps/cms/node_modules/@strapi/strapi/bin/strapi.js /usr/local/bin/strapi
WORKDIR /workspace/apps/cms
USER node
RUN test "$(pnpm --version)" = "10.11.1" \
  && command -v strapi \
  && strapi version
CMD ["pnpm", "start"]
