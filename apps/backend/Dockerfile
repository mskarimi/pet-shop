FROM node:22.14.0-bookworm-slim AS base

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@10.11.1 --activate
WORKDIR /workspace

FROM base AS dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json apps/backend/package.json
COPY apps/storefront/package.json apps/storefront/package.json
COPY apps/cms/package.json apps/cms/package.json
RUN pnpm install --frozen-lockfile

FROM dependencies AS build
COPY . .
RUN pnpm --filter @petshop/backend build \
  && pnpm --filter @petshop/backend deploy --legacy --prod /opt/pet-shop-backend

FROM node:22.14.0-bookworm-slim AS runtime
LABEL com.petshop.managed=true
ENV NODE_ENV=production
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@10.11.1 --activate
WORKDIR /app
COPY --from=build --chown=node:node /opt/pet-shop-backend ./
COPY --from=build --chown=node:node /workspace/apps/backend/.medusa ./.medusa
USER node
EXPOSE 9000
CMD ["pnpm", "start"]
