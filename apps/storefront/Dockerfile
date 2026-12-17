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
ARG NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY=build-placeholder
ARG NEXT_PUBLIC_BASE_URL=https://example.invalid
ARG NEXT_PUBLIC_LEGACY_COMMERCE_MEDIA_ORIGINS=
ARG NEXT_PUBLIC_LEGACY_COMMERCE_MEDIA_BUCKET=
ARG MEDUSA_INTERNAL_URL=http://backend:9000
ARG STRAPI_INTERNAL_URL=http://cms:1337
ENV NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY=$NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY
ENV NEXT_PUBLIC_BASE_URL=$NEXT_PUBLIC_BASE_URL
ENV NEXT_PUBLIC_LEGACY_COMMERCE_MEDIA_ORIGINS=$NEXT_PUBLIC_LEGACY_COMMERCE_MEDIA_ORIGINS
ENV NEXT_PUBLIC_LEGACY_COMMERCE_MEDIA_BUCKET=$NEXT_PUBLIC_LEGACY_COMMERCE_MEDIA_BUCKET
ENV MEDUSA_INTERNAL_URL=$MEDUSA_INTERNAL_URL
ENV STRAPI_INTERNAL_URL=$STRAPI_INTERNAL_URL
COPY . .
RUN pnpm --filter @petshop/storefront build

FROM node:22.14.0-bookworm-slim AS runtime
LABEL com.petshop.managed=true
ENV NODE_ENV=production
ENV PORT=8000
ENV HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /workspace/apps/storefront/.next/standalone ./
WORKDIR /app/apps/storefront
COPY --from=build --chown=node:node /workspace/apps/storefront/.next/static ./.next/static
COPY --from=build --chown=node:node /workspace/apps/storefront/public ./public
USER node
EXPOSE 8000
CMD ["node", "server.js"]
