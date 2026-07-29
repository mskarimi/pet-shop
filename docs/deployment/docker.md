# Docker deployment

Application-VPS deployment uses `compose.production.yml`; it contains only `nginx`, `storefront`, `backend`, and `cms`. PostgreSQL, MinIO, and Medusa session Redis are remote infrastructure dependencies.

## Commands

Copy `.env.production.example` to ignored `.env.production`, set real values, then run from any directory. Single-quote a value containing `$` so Compose does not interpolate part of a secret:

```sh
./docker/scripts/build-all.sh [tag]
./docker/scripts/up.sh
./docker/scripts/deploy.sh --build --migrate --tag 2026-07-29
./docker/scripts/status.sh
./docker/scripts/logs.sh backend
```

`up.sh` and `deploy.sh` render Compose and verify both databases plus both MinIO buckets before starting applications. Migrations are never automatic; `deploy.sh --migrate`, `migrate-backend.sh`, and `migrate-cms.sh` are explicit. The backend seed is idempotent but requires `CONFIRM_PRODUCTION_SEED=yes`; the CMS example seed is not production automation.

## Images and configuration

All Docker builds use the repository root context and Node 22.14.0/pnpm 10.11.1. Build public storefront variables are `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY` and `APP_PUBLIC_URL`; Compose supplies them. The Dockerfile's placeholder allows structural standalone-image validation only and must never be deployed. Server-only URLs and all credentials remain runtime environment values. The application Compose network is a local bridge, not `internal: true`, because application containers must reach the infrastructure VPS.

For a registry deployment, set `BACKEND_IMAGE`, `STOREFRONT_IMAGE`, `CMS_IMAGE`, and `IMAGE_TAG` to immutable registry paths/tags, then use `deploy.sh --pull --tag <tag>`. Defaults retain the requested local image names. The current Jibimo provider implements mock mode only; do not set another mode until a real provider is implemented and reviewed.

`clean.sh` only removes stopped containers from this Compose project. `--aggressive` also prunes images labelled `com.petshop.managed=true`; it never touches remote data, certificates, volumes, build cache, or unrelated images.

See [application VPS](application-vps.md), [infrastructure VPS](infrastructure-vps.md), and [Nginx](nginx.md).
